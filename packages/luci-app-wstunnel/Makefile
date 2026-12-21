include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-wstunnel
PKG_VERSION:=1.0.0
PKG_RELEASE:=1

PKG_LICENSE:=BSD-3-Clause
PKG_MAINTAINER:=MoranLixi

include $(INCLUDE_DIR)/package.mk

define Package/$(PKG_NAME)
	SECTION:=luci
	CATEGORY:=LuCI
	SUBMENU:=3. Applications
	TITLE:=WSTunnel Server Web Interface
	DEPENDS:=+luci-base
	PKGARCH:=all
endef

define Package/$(PKG_NAME)/description
	LuCI web interface for wstunnel: change listen port, check service status and view logs.
endef

define Build/Compile
endef

define Package/$(PKG_NAME)/install
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) ./files/luci-app-wstunnel.json $(1)/usr/share/luci/menu.d/luci-app-wstunnel.json

	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./files/luci-app-wstunnel.acl.json $(1)/usr/share/rpcd/acl.d/luci-app-wstunnel.json

	$(INSTALL_DIR) $(1)/usr/libexec/rpcd
	$(INSTALL_BIN) ./files/luci.wstunnel $(1)/usr/libexec/rpcd/luci.wstunnel

	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/wstunnel
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/wstunnel/index.js $(1)/www/luci-static/resources/view/wstunnel/index.js
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
