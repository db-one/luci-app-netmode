include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-netmode
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=MIT

LUCI_TITLE:=LuCI network mode switch (Router / Pure AP)
LUCI_DESCRIPTION:=One-click switch between main router and pure AP mode by toggling firewall rules only.
LUCI_DEPENDS:=+luci-base
LUCI_PKGARCH:=all

# 源文件在 Windows 上打包/拷贝时会丢可执行位，在 build 阶段补回来（镜像和 ipk 都生效）
define Build/Prepare/luci-app-netmode
	chmod 0755 $(PKG_BUILD_DIR)/root/usr/libexec/netmode.sh
endef

# 安装后：补可执行位（并沿用 luci.mk 默认的缓存清理 + rpcd reload）
define Package/$(PKG_NAME)/postinst
[ -n "$${IPKG_INSTROOT}" ] || { \
	chmod 0755 /usr/libexec/netmode.sh 2>/dev/null
	rm -f /tmp/luci-indexcache.*
	rm -rf /tmp/luci-modulecache/
	/etc/init.d/rpcd reload 2>/dev/null
	exit 0
}
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
