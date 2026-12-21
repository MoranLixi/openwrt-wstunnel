'use strict';
'require view';
'require dom';
'require uci';
'require rpc';
'require ui';

var E = dom.E;

var callStatus = rpc.declare({
	object: 'luci.wstunnel',
	method: 'status',
	expect: { running: '0', pid: '0', enabled: '0' }
});

var callLogs = rpc.declare({
	object: 'luci.wstunnel',
	method: 'logs',
	expect: { output: '' }
});

var callStart = rpc.declare({ object: 'luci.wstunnel', method: 'start', expect: { code: '0' } });
var callStop = rpc.declare({ object: 'luci.wstunnel', method: 'stop', expect: { code: '0' } });
var callRestart = rpc.declare({ object: 'luci.wstunnel', method: 'restart', expect: { code: '0' } });

function parseAddr(addr) {
	var m = /^([a-z]+):\/\/([^:]+):(\d+)$/.exec(addr || '');
	if (!m)
		return { scheme: 'wss', host: '0.0.0.0', port: '443' };
	return { scheme: m[1], host: m[2], port: m[3] };
}

function field(label, node, hint) {
	return E('div', { class: 'cbi-rowstyle-1' }, [
		E('label', { class: 'cbi-label' }, label),
		node,
		hint ? E('div', { class: 'cbi-help' }, hint) : null
	]);
}

function selectNode(name, values, current) {
	return E('select', { name: name, class: 'cbi-input' }, values.map(function (v) {
		return E('option', { value: v, selected: v === current ? 'selected' : null }, v);
	}));
}

return view.extend({
	load: function () {
		return Promise.all([
			uci.load('wstunnel'),
			callStatus(),
			callLogs({ lines: 200 })
		]);
	},

	render: function (data) {
		var status = data[1] || {};
		var logData = data[2] || {};
		var cfg = uci.get('wstunnel', 'server') || {};
		var addr = parseAddr(cfg.listen_addr);

		var enabled = E('input', { type: 'checkbox', name: 'enabled', class: 'cbi-input' });
		enabled.checked = (cfg.enabled === '1');

		var scheme = selectNode('scheme', ['wss', 'ws'], addr.scheme);
		var host = E('input', { type: 'text', name: 'host', class: 'cbi-input', value: addr.host });
		var port = E('input', { type: 'number', name: 'port', class: 'cbi-input', min: 1, max: 65535, value: addr.port });
		var secret = E('input', { type: 'text', name: 'secret', class: 'cbi-input', value: cfg.secret || '' });
		var restrict = E('input', { type: 'text', name: 'restrict_to', class: 'cbi-input', value: cfg.restrict_to || '' });
		var level = selectNode('log_level', ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'OFF'], cfg.log_level || 'INFO');
		var cert = E('input', { type: 'text', name: 'tls_certificate', class: 'cbi-input', value: cfg.tls_certificate || '' });
		var key = E('input', { type: 'text', name: 'tls_private_key', class: 'cbi-input', value: cfg.tls_private_key || '' });

		var statusBox = E('div', { class: 'cbi-section' });
		var logBox = E('pre', { class: 'wstunnel-logbox' });
		logBox.style.cssText = 'max-height:360px;overflow:auto;background:#f5f5f5;padding:8px;white-space:pre-wrap;word-break:break-all';
		logBox.textContent = logData.output || '';

		function showStatus(st) {
			statusBox.innerHTML = '';
			var running = st.running === '1' || st.running === 1 || st.running === true;
			var badge = E('span', { style: 'font-weight:bold;color:' + (running ? '#2e8b57' : '#c00') },
				running ? _('Running') : _('Stopped'));
			statusBox.appendChild(E('div', {}, [
				_('Status') + ': ', badge,
				E('span', {}, '   |   PID: ' + (st.pid || '0')),
				E('span', {}, '   |   ' + _('Enabled') + ': ' +
					(st.enabled === '1' ? _('Yes') : _('No')))
			]));
		}
		showStatus(status);

		function refreshStatus() {
			return callStatus().then(function (res) { showStatus(res); });
		}

		function refreshLogs() {
			return callLogs({ lines: 200 }).then(function (res) {
				logBox.textContent = res.output || '';
			});
		}

		function notify(title, message) {
			ui.showModal(title, [ E('p', {}, message) ]);
		}

		function runAction(call, okMessage) {
			return call().then(function (res) {
				var ok = res.code === '0' || res.code === 0;
				notify(ok ? _('Success') : _('Error'), ok ? okMessage : _('Command failed, please check the logs.'));
				return refreshStatus();
			}).catch(function (e) {
				notify(_('Error'), String(e));
			});
		}

		var saveBtn = E('button', { type: 'button', class: 'cbi-button cbi-button-apply' }, _('Save & Apply'));
		saveBtn.addEventListener('click', function () {
			var p = port.value.trim();
			if (!/^\d+$/.test(p) || Number(p) < 1 || Number(p) > 65535) {
				notify(_('Error'), _('Port must be a number between 1 and 65535.'));
				return;
			}
			var listenAddr = scheme.value + '://' + (host.value.trim() || '0.0.0.0') + ':' + p;

			uci.set('wstunnel', 'server', 'enabled', enabled.checked ? '1' : '0');
			uci.set('wstunnel', 'server', 'listen_addr', listenAddr);
			uci.set('wstunnel', 'server', 'secret', secret.value.trim());
			uci.set('wstunnel', 'server', 'restrict_to', restrict.value.trim());
			uci.set('wstunnel', 'server', 'log_level', level.value);
			uci.set('wstunnel', 'server', 'tls_certificate', cert.value.trim());
			uci.set('wstunnel', 'server', 'tls_private_key', key.value.trim());

			uci.save('wstunnel').then(function () {
				return callRestart();
			}).then(function () {
				notify(_('Success'), _('Configuration saved and service restarted.'));
				return refreshStatus();
			}).catch(function (e) {
				notify(_('Error'), String(e));
			});
		});

		var restartBtn = E('button', { type: 'button', class: 'cbi-button cbi-button-action' }, _('Restart'));
		restartBtn.addEventListener('click', function () {
			runAction(callRestart, _('Service restarted.'));
		});

		var startBtn = E('button', { type: 'button', class: 'cbi-button cbi-button-action' }, _('Start'));
		startBtn.addEventListener('click', function () {
			runAction(callStart, _('Service started.'));
		});

		var stopBtn = E('button', { type: 'button', class: 'cbi-button cbi-button-negative' }, _('Stop'));
		stopBtn.addEventListener('click', function () {
			runAction(callStop, _('Service stopped.'));
		});

		var statusRefreshBtn = E('button', { type: 'button', class: 'cbi-button' }, _('Refresh'));
		statusRefreshBtn.addEventListener('click', function () { refreshStatus(); });

		var logRefreshBtn = E('button', { type: 'button', class: 'cbi-button' }, _('Refresh logs'));
		logRefreshBtn.addEventListener('click', function () { refreshLogs(); });

		return E('div', { class: 'container' }, [
			E('h2', {}, _('WSTunnel Server')),
			E('div', { class: 'cbi-section' }, [
				E('h3', {}, _('Service status')),
				statusBox,
				E('div', { style: 'margin-top:8px' }, [ statusRefreshBtn, ' ', startBtn, ' ', stopBtn, ' ', restartBtn ])
			]),
			E('div', { class: 'cbi-section' }, [
				E('h3', {}, _('Configuration')),
				field(_('Enable'), enabled),
				field(_('Protocol'), scheme),
				field(_('Listen address'), host, _('Usually 0.0.0.0')),
				field(_('Port'), port, _('1 - 65535, e.g. 443')),
				field(_('Secret'), secret, _('WebSocket upgrade path prefix')),
				field(_('Restrict to'), restrict, _('host:port, space separated for multiple targets')),
				field(_('Log level'), level),
				field(_('TLS certificate'), cert),
				field(_('TLS private key'), key),
				E('div', { style: 'margin-top:10px' }, [ saveBtn ])
			]),
			E('div', { class: 'cbi-section' }, [
				E('h3', {}, _('Logs')),
				logRefreshBtn,
				logBox
			])
		]);
	}
});
