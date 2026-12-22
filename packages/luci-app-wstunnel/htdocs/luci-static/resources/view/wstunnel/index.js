'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

// 不声明 expect：让 ubus 返回值原样透传，避免类型强制转换导致的值丢失。
var callStatus = rpc.declare({ object: 'luci.wstunnel', method: 'status' });
var callLogs = rpc.declare({ object: 'luci.wstunnel', method: 'logs' });

var callStart = rpc.declare({ object: 'luci.wstunnel', method: 'start', expect: { code: '0' } });
var callStop = rpc.declare({ object: 'luci.wstunnel', method: 'stop', expect: { code: '0' } });
var callRestart = rpc.declare({ object: 'luci.wstunnel', method: 'restart', expect: { code: '0' } });

var wm = null;
var statusBox = null;
var logBox = null;

function parseAddr(addr) {
	var m = /^([a-z]+):\/\/([^:]+):(\d+)$/.exec(addr || '');
	if (!m)
		return { scheme: 'wss', host: '0.0.0.0', port: '443' };
	return { scheme: m[1], host: m[2], port: m[3] };
}

function setContent(node, children) {
	while (node.firstChild)
		node.removeChild(node.firstChild);
	(Array.isArray(children) ? children : [ children ]).forEach(function (c) {
		if (c != null)
			node.appendChild(c);
	});
}

function rewriteAddr(section_id, part, value) {
	var a = parseAddr(uci.get('wstunnel', section_id, 'listen_addr'));
	a[part] = value;
	uci.set('wstunnel', section_id, 'listen_addr', a.scheme + '://' + a.host + ':' + a.port);
}

// 给“虚拟字段”装上读写方法：它们不对应独立的 UCI 项，
// 而是从 listen_addr 拆出协议/主机/端口，保存时再重组回去。
function virtualAddrField(o, part) {
	o.cfgvalue = function (section_id) {
		return parseAddr(uci.get('wstunnel', section_id, 'listen_addr'))[part];
	};
	o.write = function (section_id, value) {
		rewriteAddr(section_id, part, value);
	};
}

function showStatus(st) {
	st = st || {};
	// 若 RPC 调用失败，把错误显示出来，便于定位（而不是静默显示全 0）
	if (st.__error) {
		setContent(statusBox, E('div', { 'style': 'color:#c00' },
			'状态读取失败: ' + st.__error));
		return;
	}
	var running = String(st.running) === '1';
	var badge = E('span', {
		'class': 'label',
		'style': 'font-weight:bold;color:' + (running ? '#2e8b57' : '#c00')
	}, running ? '运行中' : '已停止');
	setContent(statusBox, [
		E('div', {}, [
			'状态: ', badge,
			'   |   PID: ' + (st.pid || '0'),
			'   |   开机启用: ' + (String(st.enabled) === '1' ? '是' : '否')
		])
	]);
}

function refreshStatus() {
	return callStatus().then(showStatus).catch(function (e) {
		showStatus({ __error: String(e) });
	});
}

// 解析一条 wstunnel 日志行，提取可读信息。
// 典型格式（syslog 前缀 + procd 捕获的 wstunnel 输出）：
//   Tue Dec 22 07:32:15 2026 daemon.info wstunnel[2948]: 2026-12-21T23:32:15.798946Z  INFO cnx{peer="1.2.3.4:1234"}: wstunnel::...: Accepting connection
function parseLogLine(line) {
	// 去掉 syslog 前缀 "<...> wstunnel[<pid>]: "
	line = line.replace(/^.*?wstunnel\[\d+\]:\s*/, '');
	// 去掉 wstunnel 自带的时间戳（syslog 已有本地时间，避免重复）
	line = line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z\s*/, '');

	var level = '', color = '#666';
	var m = /^\s*(TRACE|DEBUG|INFO|WARN|ERROR)\b\s*/.exec(line);
	if (m) {
		level = m[1];
		line = line.slice(m[0].length);
		color = { ERROR: '#c00', WARN: '#e69500', INFO: '#2e8b57', DEBUG: '#1a73e8', TRACE: '#888' }[level] || '#666';
	}

	// 提取 peer 地址，并把 "cnx{peer=...}" 这段前缀去掉，留动作正文
	var peer = '';
	var pm = /cnx\{peer="([^"]+)"\}/.exec(line);
	if (pm) {
		peer = pm[1];
		line = line.replace(/cnx\{peer="[^"]+"\}\s*:?\s*/, '');
	}
	// 去掉冗长的模块路径 "wstunnel::tunnel::server::server:"
	line = line.replace(/wstunnel::[\w:]+:\s*/g, '');
	// 去掉内部 span 视觉标记残留（保险）
	line = line.replace(/\x1b\[[0-9;]*m/g, '').trim();

	return { level: level, color: color, peer: peer, msg: line };
}

function levelTag(level, color) {
	if (!level)
		return null;
	return E('span', {
		'style': 'display:inline-block;min-width:44px;text-align:center;padding:0 6px;margin-right:8px;'
			+ 'border-radius:3px;color:#fff;background:' + color + ';font-size:11px;font-weight:bold'
	}, level);
}

function formatLogs(res) {
	res = res || {};
	if (res.__error)
		return [ E('div', { 'style': 'color:#c00' }, '日志读取失败: ' + res.__error) ];
	var out = res.output || '';
	if (!out.trim())
		return [ E('div', { 'style': 'color:#888' }, '（暂无 wstunnel 日志。服务产生连接或报错后才会记录。）') ];

	var lines = out.split('\n');
	var rows = [];
	lines.forEach(function (line) {
		if (!line.trim())
			return;
		var p = parseLogLine(line);
		var msg = p.msg;
		if (p.peer)
			msg = '[ ' + p.peer + ' ]  ' + msg;
		rows.push(E('div', {
			'style': 'display:flex;align-items:flex-start;padding:3px 0;border-bottom:1px solid #e8e8e8;line-height:1.45'
		}, [
			levelTag(p.level, p.color),
			E('span', { 'style': 'flex:1;word-break:break-word' }, msg)
		]));
	});
	return rows;
}

function refreshLogs() {
	return callLogs({ lines: 200 }).then(function (res) {
		setContent(logBox, formatLogs(res));
	}).catch(function (e) {
		setContent(logBox, [ E('div', { 'style': 'color:#c00' }, '日志读取失败: ' + String(e)) ]);
	});
}

function notify(title, message) {
	ui.showModal(title, [ E('p', {}, message) ]);
}

function runAction(call, okMessage) {
	return call().then(function (res) {
		var ok = res.code === '0' || res.code === 0;
		notify(ok ? '成功' : '错误', ok ? okMessage : '操作失败，请查看日志。');
		return refreshStatus();
	}).catch(function (e) {
		notify('错误', String(e));
	});
}

return view.extend({
	load: function () {
		// 单个 RPC 失败不应拖垮整个页面：把错误带回视图显示，便于定位
		return Promise.all([
			uci.load('wstunnel'),
			callStatus().catch(function (e) { return { __error: String(e) }; }),
			callLogs({ lines: 200 }).catch(function (e) { return { output: '', __error: String(e) }; })
		]);
	},

	render: function (data) {
		var status = data[1] || {};
		var logData = data[2] || {};

		// 配置表单用 form.Map 渲染，自动套用当前 LuCI 主题样式
		wm = new form.Map('wstunnel', 'WSTunnel', '配置 wstunnel 服务端，查看运行状态与日志。');
		var s = wm.section(form.TypedSection, 'wstunnel', '服务端配置');
		s.anonymous = true;

		var o = s.option(form.Flag, 'enabled', '启用');
		o.default = '0';

		o = s.option(form.ListValue, 'scheme', '协议');
		o.value('wss', 'wss (TLS)');
		o.value('ws', 'ws');
		o.default = 'wss';
		virtualAddrField(o, 'scheme');

		o = s.option(form.Value, 'host', '监听地址');
		o.default = '0.0.0.0';
		o.rmempty = false;
		virtualAddrField(o, 'host');

		o = s.option(form.Value, 'port', '端口');
		o.default = '443';
		o.rmempty = false;
		virtualAddrField(o, 'port');

		o = s.option(form.Value, 'secret', '密钥', 'WebSocket 升级路径前缀');

		o = s.option(form.Value, 'restrict_to', '转发目标', '格式 host:port，多个以空格分隔');

		o = s.option(form.ListValue, 'log_level', '日志级别');
		o.value('TRACE');
		o.value('DEBUG');
		o.value('INFO');
		o.value('WARN');
		o.value('ERROR');
		o.value('OFF');
		o.default = 'INFO';

		o = s.option(form.Value, 'tls_certificate', 'TLS 证书');

		o = s.option(form.Value, 'tls_private_key', 'TLS 私钥');

		o = s.option(form.Button, 'save_restart', '保存并重启', '保存配置并重启服务使配置生效');
		o.inputstyle = 'apply';
		o.onclick = function () {
			return wm.save().then(function () {
				return callRestart();
			}).then(function () {
				return refreshStatus();
			});
		};

		// 状态区（标准 cbi-section 样式）
		statusBox = E('div');
		showStatus(status);
		var statusSection = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, '服务状态'),
			statusBox,
			E('div', { 'style': 'margin-top:8px' }, [
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': function () { return runAction(callStart, '服务已启动'); }
				}, '启动'),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-negative',
					'click': function () { return runAction(callStop, '服务已停止'); }
				}, '停止'),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': function () { return runAction(callRestart, '服务已重启'); }
				}, '重启'),
				' ',
				E('button', {
					'class': 'cbi-button',
					'click': function () { return refreshStatus(); }
				}, '刷新')
			])
		]);

		// 日志区（标准 cbi-section 样式）
		logBox = E('div', {
			'style': 'max-height:420px;overflow:auto;background:#f5f5f5;padding:8px 10px;font-size:12px'
		});
		setContent(logBox, formatLogs(logData));
		var legend = E('div', { 'style': 'margin:6px 0;font-size:11px;color:#888' }, [
			'级别: ',
			E('span', { 'style': 'color:#c00' }, 'ERROR'), '  ',
			E('span', { 'style': 'color:#e69500' }, 'WARN'), '  ',
			E('span', { 'style': 'color:#2e8b57' }, 'INFO'), '  ',
			E('span', { 'style': 'color:#1a73e8' }, 'DEBUG'), '  ',
			E('span', { 'style': 'color:#888' }, 'TRACE')
		]);
		var logSection = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, 'WSTunnel 日志'),
			E('div', { 'style': 'margin-bottom:8px' }, [
				E('button', {
					'class': 'cbi-button',
					'click': function () { return refreshLogs(); }
				}, '刷新日志')
			]),
			legend,
			logBox
		]);

		return wm.render().then(function (mapEl) {
			return E('div', {}, [ statusSection, mapEl, logSection ]);
		});
	}
});
