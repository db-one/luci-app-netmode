'use strict';

'require view';
'require fs';
'require ui';

var SCRIPT = '/usr/libexec/netmode.sh';

function parseKV(text) {
	var out = {};

	String(text || '').split(/\n/).forEach(function(line) {
		var i = line.indexOf('=');
		if (i > 0)
			out[line.substring(0, i).trim()] = line.substring(i + 1).trim();
	});

	return out;
}

function button(label, cls, disabled, onclick) {
	var attrs = { 'class': 'btn cbi-button ' + cls };

	if (disabled)
		attrs.disabled = 'disabled';
	else
		attrs.click = onclick;

	return E('button', attrs, label);
}

return view.extend({
	load: function() {
		return fs.exec(SCRIPT, [ 'status' ]).then(function(res) {
			return parseKV(res && res.stdout);
		}).catch(function() {
			return { mode: 'unknown', guest: 'unknown' };
		});
	},

	render: function(st) {
		var self = this;
		var s = st || {};
		var isRouter = (s.mode === 'router');
		var isAp = (s.mode === 'ap');
		var guestOn = (s.guest === 'on');
		var homeNet = s.home_net || _('未知');
		var guestNet = s.guest_net || _('未知');
		var blockHome = s.block_home_net || _('未知');
		var wanNames = { dhcp: 'DHCP 客户端', pppoe: 'PPPoE', static: _('静态地址'), none: _('未配置') };
		var wanText = (s.wan_proto && s.wan_proto !== 'none')
			? (wanNames[s.wan_proto] || s.wan_proto)
			: (isRouter
				? _('未配置（主路由模式需要在「网络 → 接口」里配置 WAN）')
				: _('未启用（纯 AP 模式，路由由上游负责）'));

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('路由 / AP 模式切换')),
			E('div', { 'class': 'cbi-map-descr' },
				_('仅切换访客网络（') + guestNet + _('）的出网路径：纯 AP 模式经 br-lan 转给上游，主路由模式经 wan 出网。')),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('当前状态')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('运行模式')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('strong', {}, isRouter ? _('主路由模式') : (isAp ? _('纯 AP 模式') : _('未知（未初始化）')))
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('LAN 口地址')),
					E('div', { 'class': 'cbi-value-field' }, 'http://' + (s.lan_ip || '?') + '/')
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('主网 / 访客网段')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('span', { 'class': 'ifacebadge' }, homeNet),
						'  /  ',
						E('span', { 'class': 'ifacebadge' }, guestNet)
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('WAN 接口')),
					E('div', { 'class': 'cbi-value-field' }, wanText)
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('访客网络')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('strong', {}, guestOn ? _('已开启') : (s.guest === 'off' ? _('已关闭') : _('未知'))),
						' ',
						E('span', { 'class': 'ifacebadge' },
							(s.guest_ssid || _('未知')) + (s.guest_iface ? ' (' + s.guest_iface + ')' : ''))
					])
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('模式切换')),
				E('div', { 'class': 'cbi-section-descr' }, [
					_('本开关只改变访客网络的出网路径，不涉及主网设备、访客 WiFi 的启停，也不修改 LAN 口地址与 DHCP 配置。'),
					E('br'),
					_('纯 AP 模式：访客经 br-lan 转发给上游爱快，靠 lan zone 做 SNAT（masq=1）。'),
					E('br'),
					_('主路由模式：访客改走 wan zone，新增 Guest-Allow-WAN 并把 lan zone masq 设为 0。'),
					E('br'),
					_('两种模式下的访客隔离规则不变：禁止访问 ') + blockHome + _(' 家庭主网，访客之间二层隔离。')
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('切换模式')),
					E('div', { 'class': 'cbi-value-field' }, [
						button(_('切换为纯 AP'), 'cbi-button-action', isAp, function() {
							self.handleMode('ap');
						}),
						' ',
						button(_('切换为主路由'), 'cbi-button-apply', isRouter, function() {
							self.handleMode('router');
						})
					])
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('访客隔离网段')),
				E('div', { 'class': 'cbi-section-descr' }, [
					_('对应防火墙 Guest-Block-Home 的 dest_ip，访客禁止访问这些网段（多个网段用空格分隔）。修改后立即生效，无需重跑初始化脚本。')
				]),
				(blockHome !== homeNet && String(blockHome).indexOf(homeNet) < 0)
					? E('div', { 'class': 'cbi-value' }, [
						E('div', { 'class': 'cbi-value-field' }, [
							E('p', { 'class': 'alert-message warning' },
								_('当前拦截网段与 LAN 口主网段 ') + homeNet + _(' 不一致，访客可能访问主网，建议点「按 LAN 口自动同步」。'))
						])
					])
					: '',
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('禁止访问网段')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('input', {
							'type': 'text',
							'id': 'block_home_input',
							'class': 'cbi-input-text',
							'value': s.block_home_net || '',
							'placeholder': '192.168.1.0/24',
							'style': 'width: 280px; padding: 6px 10px; border: 1px solid #d1d5db; border-radius: 5px; font-family: ui-monospace, monospace;'
						}),
						' ',
						button(_('保存'), 'cbi-button-apply', false, function() {
							var input = document.getElementById('block_home_input');
							var val = (input && input.value || '').trim();
							self.handleSaveBlock(val ? val.split(/\s+/) : []);
						}),
						' ',
						button(_('按 LAN 口自动同步'), 'cbi-button-action', false, function() {
							self.handleSyncBlock();
						})
					])
				])
			])
		]);
	},

	handleMode: function(target) {
		var self = this;
		var toRouter = (target === 'router');

		var lines = toRouter ? [
			E('li', {}, _('新增 firewall.guest_rule_allow_wan（Guest-Allow-WAN，guest → wan ACCEPT）')),
			E('li', {}, _('把 lan zone 的 masq 改为 0'))
		] : [
			E('li', {}, _('删除 firewall.guest_rule_allow_wan')),
			E('li', {}, _('把 lan zone 的 masq 恢复为 1'))
		];

		var body = [
			E('p', {}, _('仅调整访客网络的出网路径（主网设备、访客隔离规则与访客 WiFi 开关均不变），将执行以下防火墙修改：')),
			E('ul', {}, lines)
		];

		if (toRouter) {
			body.push(E('p', { 'class': 'alert-message warning' },
				_('注意：LAN 口地址不变。请先把上行网线接到 WAN 口并断开/移除原主路由（爱快），再到「网络 → 接口」配置好 WAN 并开启 LAN DHCP（dhcp.lan.ignore=0），否则主网设备无法上网。')));
		}

		body.push(E('div', { 'class': 'right' }, [
			E('button', { 'class': 'btn', 'click': ui.hideModal }, _('取消')),
			' ',
			E('button', {
				'class': 'btn cbi-button cbi-button-apply important',
				'click': function() {
					self.runMode(target);
				}
			}, _('确认切换'))
		]));

		ui.showModal(toRouter ? _('切换为主路由模式') : _('切换为纯 AP 模式'), body);
	},

	runMode: function(target) {
		var self = this;

		ui.showModal(_('正在切换'), [
			E('p', {}, _('正在应用配置，请稍候…'))
		]);

		return fs.exec(SCRIPT, [ 'mode', target ]).then(function(res) {
			var ok = !!(res && res.code === 0);
			var out = ((res && res.stdout) || '') + ((res && res.stderr) ? '\n' + res.stderr : '');

			self.showResult(ok, ok ? _('切换完成') : _('切换失败'), out);
		}).catch(function(err) {
			self.showResult(false, _('操作失败'),
				(err && err.name === 'PermissionError')
					? _('权限不足：请确认 ACL 文件已安装且 rpcd 已重启。')
					: String(err));
		});
	},

	handleSaveBlock: function(cidrs) {
		var self = this;
		if (!cidrs.length) {
			self.showResult(false, _('操作失败'), _('请输入至少一个网段，例如 192.168.1.0/24'));
			return;
		}
		ui.showModal(_('正在保存'), [ E('p', {}, _('正在更新防火墙规则，请稍候…')) ]);
		return fs.exec(SCRIPT, [ 'block' ].concat(cidrs)).then(function(res) {
			var ok = !!(res && res.code === 0);
			var out = ((res && res.stdout) || '') + ((res && res.stderr) ? '\n' + res.stderr : '');
			self.showResult(ok, ok ? _('保存成功') : _('保存失败'), out);
		}).catch(function(err) {
			self.showResult(false, _('操作失败'),
				(err && err.name === 'PermissionError')
					? _('权限不足：请确认 ACL 文件已安装且 rpcd 已重启。')
					: String(err));
		});
	},

	handleSyncBlock: function() {
		var self = this;
		ui.showModal(_('正在同步'), [ E('p', {}, _('正在按 LAN 口网段更新防火墙规则，请稍候…')) ]);
		return fs.exec(SCRIPT, [ 'sync-block' ]).then(function(res) {
			var ok = !!(res && res.code === 0);
			var out = ((res && res.stdout) || '') + ((res && res.stderr) ? '\n' + res.stderr : '');
			self.showResult(ok, ok ? _('同步成功') : _('同步失败'), out);
		}).catch(function(err) {
			self.showResult(false, _('操作失败'),
				(err && err.name === 'PermissionError')
					? _('权限不足：请确认 ACL 文件已安装且 rpcd 已重启。')
					: String(err));
		});
	},

	showResult: function(ok, title, text) {
		ui.showModal(title, [
			E('pre', { 'style': 'white-space: pre-wrap; max-height: 240px; overflow: auto;' }, text || ''),
			E('div', { 'class': 'right' }, [
				E('button', {
					'class': 'btn cbi-button',
					'click': function() {
						ui.hideModal();
						window.location.reload();
					}
				}, _('确定'))
			])
		]);
	}
});
