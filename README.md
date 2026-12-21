# wstunnel for OpenWrt (aarch64)

为 OpenWrt 打包的 wstunnel 服务端安装包，目标架构 aarch64_cortex-a53，**同时提供 IPK 与 APK 两种格式**。

本仓库通过 GitHub Actions 自动跟踪上游 erebe/wstunnel 的最新 Release，自动更新版本号、编译 IPK/APK 并发布到 Releases。

## 特性

- 双格式发布：`.ipk`（OpenWrt 24.10 及更早，opkg）与 `.apk`（OpenWrt 25.12 及以上，apk）
- 基于 OpenWrt SDK 编译，aarch64_cortex-a53 架构
- 提供 procd 风格的 init.d 启动脚本（/etc/init.d/wstunnel）
- 提供 UCI 配置文件（/etc/config/wstunnel）
- CI 每天检查上游版本，有新版本时自动更新 PKG_VERSION 并重新编译发布
- 也可手动触发编译

## 目录结构

```text
.
├── Makefile
├── files/
│   └── etc/
│       ├── config/
│       │   └── wstunnel
│       └── init.d/
│           └── wstunnel
└── .github/
    └── workflows/
        └── build.yml
```

## 安装包格式选择

| 格式 | 适用系统 | 包管理器 | 安装命令 |
| --- | --- | --- | --- |
| `wstunnel_*.ipk` | OpenWrt 24.10 及更早 | opkg | `opkg install /tmp/wstunnel_*.ipk` |
| `wstunnel-*.apk` | OpenWrt 25.12 及以上 | apk | `apk add --allow-untrusted /tmp/wstunnel-*.apk` |

> 包格式由 SDK 决定，不是 Makefile 里的开关：OpenWrt 25.12 起默认 `CONFIG_USE_APK=y`，因此 `.apk` 由 25.12 SDK 编译、`.ipk` 由 23.05 SDK 编译。同一份 Makefile 无需改动，CI 用两套 SDK 并行构建。

## 安装

1. 打开本仓库的 Releases 页面。
2. 根据路由器系统版本下载对应安装包：
   - OpenWrt 24.10 及更早：`wstunnel_*_aarch64_cortex-a53.ipk`
   - OpenWrt 25.12 及以上：`wstunnel-*.apk`
3. 上传到路由器并安装：

```
# opkg（OpenWrt 24.10 及更早）
scp wstunnel_*.ipk root@192.168.1.1:/tmp/
ssh root@192.168.1.1
opkg install /tmp/wstunnel_*.ipk
```

```
# apk（OpenWrt 25.12 及以上）
scp wstunnel-*.apk root@192.168.1.1:/tmp/
ssh root@192.168.1.1
apk add --allow-untrusted /tmp/wstunnel-*.apk
```

提示：用本地文件路径安装 apk 时，该包会被写入 `/etc/apk/world` 并锁定当前版本，`apk upgrade` 不会自动升级它；需升级时重新执行上面的 `apk add` 命令即可。可先运行 `opkg --version` 或 `apk --version` 判断路由器使用哪种包管理器。

## 配置

配置文件位于 /etc/config/wstunnel：
```
config wstunnel 'server'
    option enabled '1'
    option listen_addr 'wss://0.0.0.0:443'
    option secret 'secret'
    option restrict_to 'localhost:51820'
    option log_level 'INFO'
    # option tls_certificate '/etc/wstunnel/server.crt'
    # option tls_private_key '/etc/wstunnel/server.key'
```
修改后重启服务：
```
/etc/init.d/wstunnel restart
```
查看日志：
```
logread -e wstunnel
```
## 服务管理
```
/etc/init.d/wstunnel start
/etc/init.d/wstunnel stop
/etc/init.d/wstunnel restart
/etc/init.d/wstunnel enable
/etc/init.d/wstunnel disable
```
## 自动编译与发布

- push 到 main/master：立即编译并发布
- 每天 06:00 (UTC) 定时检查上游最新 tag，有变化则自动更新并编译发布
- 手动触发：Actions 页面 Run workflow
- 构建矩阵并行跑两套 SDK：`23.05.5` 产出 IPK，`25.12.7` 产出 APK

发布时以 v<版本号> 作为 tag 创建 GitHub Release，并同时附带编译好的 IPK 和 APK。

## 手动编译

在 GitHub Actions 中：Actions → Build OpenWrt packages for wstunnel (aarch64, IPK + APK) → Run workflow。

本地编译需要 Linux 环境和 OpenWrt SDK，两种格式分别用对应的 SDK 编译：

```
# 1) 编译 .ipk（OpenWrt 23.05.5 SDK）
wget https://downloads.openwrt.org/releases/23.05.5/targets/sunxi/cortexa53/openwrt-sdk-23.05.5-sunxi-cortexa53_gcc-12.3.0_musl.Linux-x86_64.tar.xz
mkdir sdk && tar -xJf openwrt-sdk-*.tar.xz -C sdk --strip-components=1
mkdir -p sdk/package/wstunnel
cp Makefile sdk/package/wstunnel/
cp -r files sdk/package/wstunnel/
cd sdk
./scripts/feeds update -a
./scripts/feeds install -a
make defconfig
make package/wstunnel/compile V=99
# 产物：sdk/bin/packages/*/*/wstunnel*.ipk
```

```
# 2) 编译 .apk（OpenWrt 25.12.7 SDK，默认 CONFIG_USE_APK=y）
wget https://downloads.openwrt.org/releases/25.12.7/targets/sunxi/cortexa53/openwrt-sdk-25.12.7-sunxi-cortexa53_gcc-14.3.0_musl.Linux-x86_64.tar.zst
mkdir sdk-apk && tar -I zstd -xf openwrt-sdk-*.tar.zst -C sdk-apk --strip-components=1
mkdir -p sdk-apk/package/wstunnel
cp Makefile sdk-apk/package/wstunnel/
cp -r files sdk-apk/package/wstunnel/
cd sdk-apk
./scripts/feeds update -a
./scripts/feeds install -a
make defconfig
make package/wstunnel/compile V=99
# 产物：sdk-apk/bin/packages/*/*/wstunnel*.apk
```

## 注意事项

- 本包使用上游预编译的 linux_arm64 二进制，PKG_HASH 当前为 skip。
- 默认监听 wss://0.0.0.0:443，需要开放对应端口。
- secret 会作为 WebSocket 升级路径前缀，请务必修改为强随机值。
- SDK 与 feeds 版本需成对使用：25.12 及以上出 apk，24.10 及以下出 ipk，不要把新版本 feeds 用于旧 SDK。
- 25.12 SDK 的压缩包为 `.tar.zst`，解压需要 `zstd`；宿主编译依赖还包括 `file gawk gettext libelf-dev libssl-dev rsync unzip`（CI 已自动安装）。

## 相关链接

- 上游项目：https://github.com/erebe/wstunnel
- 上游文档：https://github.com/erebe/wstunnel#readme
- OpenWrt：https://openwrt.org/

## License

本仓库的打包脚本和配置文件遵循 BSD-3-Clause；wstunnel 本身遵循其上游许可证（BSD-3-Clause）。
