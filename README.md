# luci-app-netmode

LuCI 一键切换「路由 / 纯 AP」模式，**只改防火墙**，专门针对访客网络（10.0.9.0/24）的出网路径，不影响主网设备、访客隔离规则、LAN 口地址与 DHCP。适用于 ImmortalWrt / OpenWrt 23.05+（fw4，JS LuCI）。

## 功能

| 操作 | 改动 |
|---|---|
| 切换为主路由 | 新增 `Guest-Allow-WAN`（guest→wan ACCEPT）；`lan` zone `masq=0` |
| 切换为纯 AP | 删除 `Guest-Allow-WAN`；`lan` zone `masq=1` |
| 访客隔离网段 | 修改 `Guest-Block-Home` 的 `dest_ip`，或按 LAN 口网段一键同步 |

模式以 `Guest-Allow-WAN` 规则是否存在来判断；访客 SSID、主网段、访客网段均从 UCI 配置实时读取。

## 安装

编译进固件：把本目录放到 ImmortalWrt 源码 `package/` 下，`make menuconfig` → LuCI → Applications → 勾选 `luci-app-netmode`，然后正常编译。

现网临时部署（把 `root/` 下的文件拷到路由器对应路径）：

```sh
cp root/usr/libexec/netmode.sh /usr/libexec/
cp root/usr/share/luci/menu.d/luci-app-netmode.json /usr/share/luci/menu.d/
cp root/usr/share/rpcd/acl.d/luci-app-netmode.json /usr/share/rpcd/acl.d/
mkdir -p /www/luci-static/resources/view
cp htdocs/luci-static/resources/view/netmode.js /www/luci-static/resources/view/
chmod 755 /usr/libexec/netmode.sh
/etc/init.d/rpcd reload
```

重新登录 LuCI，在「网络 → 路由 / AP 模式切换」打开页面。

## 命令行

```sh
netmode.sh status                 # 查看当前状态
netmode.sh mode router            # 切主路由
netmode.sh mode ap                # 切纯 AP
netmode.sh block 192.168.1.0/24   # 设置访客禁止访问网段（可多个，空格分隔）
netmode.sh sync-block             # 按当前 LAN 口网段自动同步
```

## 注意事项

- **切主路由前**：先把上行网线接到 WAN 口，断开/移除原主路由（爱快），在「网络 → 接口」配好 WAN 并开启 LAN DHCP（`dhcp.lan.ignore=0`），确认 `lan→wan` 转发存在。
- **改 LAN 口网段后**：在本页面点「按 LAN 口自动同步」，把 `Guest-Block-Home` 的 `dest_ip` 对齐到新主网段；否则访客会访问到新主网。
- 两种模式都不修改 `network.lan` 的 IP / 网关 / DNS，也不修改 `dhcp.lan`。
