#!/bin/sh
# ============================================================
# 一键网络模式切换：主路由 <-> 纯 AP（旁路由）
#
# 用法：
#   netmode.sh status          输出当前状态（key=value）
#   netmode.sh mode ap         切换为纯 AP 模式
#   netmode.sh mode router     切换为主路由模式
#   netmode.sh block <CIDR...> 设置 Guest-Block-Home 禁止访问的网段
#   netmode.sh sync-block      按当前 LAN 口网段自动同步 Guest-Block-Home
#
# 只改防火墙，不动 network.lan（IP/网关/DNS）、不动 dhcp：
#
# 切主路由：
#   + firewall.guest_rule_allow_wan（Guest-Allow-WAN：guest -> wan ACCEPT）
#   + lan zone masq = 0（访客改走 wan zone 做 NAT）
#
# 切纯 AP：
#   - firewall.guest_rule_allow_wan
#   + lan zone masq = 1（访客经 br-lan 出网，靠 lan zone 做 SNAT）
# ============================================================

uci_get() {
	uci -q get "$1" 2>/dev/null
}

die() {
	echo "错误：$*"
	exit 1
}

find_lan_zone() {
	uci show firewall 2>/dev/null | sed -n "s/^firewall\.\([^=]*\)\.name='lan'\$/\1/p" | head -n 1
}

# 当前是否主路由模式：以 Guest-Allow-WAN 规则是否存在为准
is_router_mode() {
	uci -q get firewall.guest_rule_allow_wan >/dev/null 2>&1
}

# 找到绑定 guest 网络的无线接口（初始化脚本里是 default_radio0，即 JDC_Guest）
guest_iface() {
	local s
	for s in $(uci show wireless 2>/dev/null | sed -n "s/^wireless\.\([^.]*\)\.network='guest'\$/\1/p"); do
		echo "$s"
		return 0
	done
	return 1
}

guest_state() {
	local iface dev dis rdis
	iface="$(guest_iface)" || { echo 'off'; return 0; }
	dis="$(uci_get "wireless.${iface}.disabled")"
	dev="$(uci_get "wireless.${iface}.device")"
	rdis=""
	[ -n "$dev" ] && rdis="$(uci_get "wireless.${dev}.disabled")"
	if [ "$dis" = "1" ] || [ "$rdis" = "1" ]; then
		echo 'off'
	else
		echo 'on'
	fi
}

switch_router() {
	local LAN_ZONE
	if is_router_mode; then
		echo "当前已经是主路由模式，无需切换"
		return 0
	fi
	LAN_ZONE="$(find_lan_zone)"
	[ -n "$LAN_ZONE" ] || die "未找到 name='lan' 的 firewall zone"

	uci set firewall.guest_rule_allow_wan=rule
	uci set firewall.guest_rule_allow_wan.name='Guest-Allow-WAN'
	uci set firewall.guest_rule_allow_wan.src='guest'
	uci set firewall.guest_rule_allow_wan.dest='wan'
	uci set firewall.guest_rule_allow_wan.proto='all'
	uci set firewall.guest_rule_allow_wan.target='ACCEPT'
	uci set "firewall.${LAN_ZONE}.masq=0"

	uci commit firewall
	/etc/init.d/firewall restart 2>/dev/null

	echo "已切换为主路由模式"
	echo "  + Guest-Allow-WAN（访客经 wan 出网）"
	echo "  + lan zone masq=0（访客由 wan zone 做 NAT）"
	echo "提示：LAN 口地址不变；请确认 WAN 已接好、LAN DHCP 已开启（dhcp.lan.ignore=0）、lan→wan 转发存在。"
}

switch_ap() {
	local LAN_ZONE
	if ! is_router_mode; then
		echo "当前已经是纯 AP 模式，无需切换"
		return 0
	fi
	LAN_ZONE="$(find_lan_zone)"
	[ -n "$LAN_ZONE" ] || die "未找到 name='lan' 的 firewall zone"

	uci -q delete firewall.guest_rule_allow_wan
	uci set "firewall.${LAN_ZONE}.masq=1"

	uci commit firewall
	/etc/init.d/firewall restart 2>/dev/null

	echo "已切换为纯 AP 模式"
	echo "  - Guest-Allow-WAN"
	echo "  + lan zone masq=1（访客经 br-lan 出网做 SNAT）"
}

# 由接口的 ipaddr / netmask 计算网段（CIDR），用于页面动态显示，不写死 IP 段
calc_net() {
	local cfg="$1" ip mask out net prefix
	ip="$(uci_get "${cfg}.ipaddr")"
	ip="${ip%% *}"
	[ -n "$ip" ] || return 1
	mask="$(uci_get "${cfg}.netmask")"
	[ -n "$mask" ] || mask='255.255.255.0'
	out="$(ipcalc.sh "$ip" "$mask" 2>/dev/null)"
	net="$(echo "$out" | sed -n 's/^NETWORK=//p' | head -n 1)"
	prefix="$(echo "$out" | sed -n 's/^PREFIX=//p' | head -n 1)"
	# ipcalc.sh 不可用时按 /24 兜底
	[ -n "$net" ] || net="$(echo "$ip" | cut -d. -f1-3).0"
	[ -n "$prefix" ] || prefix=24
	echo "${net}/${prefix}"
}

# 校验 CIDR（如 192.168.1.0/24），不依赖外部命令
valid_cidr() {
	local cidr="$1" ip pre a b c d rest o
	ip="${cidr%%/*}"
	pre="${cidr##*/}"
	[ "$ip" != "$cidr" ] || return 1
	case "$pre" in ''|*[!0-9]*) return 1 ;; esac
	[ "$pre" -le 32 ] 2>/dev/null || return 1
	a="${ip%%.*}"; rest="${ip#*.}"
	b="${rest%%.*}"; rest="${rest#*.}"
	c="${rest%%.*}"; d="${rest#*.}"
	[ "$ip" = "${a}.${b}.${c}.${d}" ] || return 1
	for o in "$a" "$b" "$c" "$d"; do
		case "$o" in ''|*[!0-9]*) return 1 ;; esac
		[ "$o" -le 255 ] 2>/dev/null || return 1
	done
	return 0
}

set_block_home() {
	local cidrs="" c
	[ $# -gt 0 ] || die "用法: $0 block <CIDR> [CIDR ...]"
	for c in "$@"; do
		valid_cidr "$c" || die "无效的网段格式：$c（示例：192.168.1.0/24）"
		cidrs="${cidrs:+$cidrs }$c"
	done
	[ -n "$(uci_get firewall.guest_rule_block_home)" ] || die "找不到 firewall.guest_rule_block_home 规则"
	uci set firewall.guest_rule_block_home.dest_ip="$cidrs"
	uci commit firewall
	/etc/init.d/firewall restart 2>/dev/null
	echo "访客禁止访问的主网段已更新为：$cidrs"
}

sync_block_home() {
	local home_net
	home_net="$(calc_net network.lan)" || die "无法从 network.lan 计算主网段"
	set_block_home "$home_net"
}

do_status() {
	local mode lan_ip iface ssid guest wan_proto home_net guest_net block_home_net
	if is_router_mode; then
		mode=router
	else
		mode=ap
	fi
	lan_ip="$(uci_get network.lan.ipaddr)"
	lan_ip="${lan_ip%% *}"
	iface="$(guest_iface 2>/dev/null)"
	ssid=""
	[ -n "$iface" ] && ssid="$(uci_get "wireless.${iface}.ssid")"
	guest="off"
	[ -n "$iface" ] && guest="$(guest_state)"
	wan_proto="$(uci_get network.wan.proto)"
	home_net="$(calc_net network.lan)"
	guest_net="$(calc_net network.guest)"
	echo "mode=$mode"
	echo "lan_ip=$lan_ip"
	echo "home_net=$home_net"
	echo "guest_net=$guest_net"
	echo "block_home_net=$(uci_get firewall.guest_rule_block_home.dest_ip)"
	echo "guest=$guest"
	echo "guest_ssid=$ssid"
	echo "guest_iface=$iface"
	echo "wan_proto=$wan_proto"
}

case "$1" in
	status)
		do_status
		;;
	mode)
		case "$2" in
			ap) switch_ap ;;
			router) switch_router ;;
			*) echo "用法: $0 mode ap|router"; exit 1 ;;
		esac
		;;
	block)
		shift
		set_block_home "$@"
		;;
	sync-block)
		sync_block_home
		;;
	*)
		echo "用法: $0 status | mode ap|router | block <CIDR...> | sync-block"
		exit 1
		;;
esac
