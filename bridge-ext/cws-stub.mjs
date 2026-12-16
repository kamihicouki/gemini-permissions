// Chrome Web Store (CWS) Edition Stub — contains zero privileged bridge APIs.
// Provides edition metadata so the Side Panel renders the OSS Full Edition showcase & upgrade guide.

export const EDITION = "cws";
export const HAS_CDP_BRIDGE = false;
export const NATIVE_HOST_NAME = "com.kamihicouki.gemini_gravity_bridge";
export const BRIDGE_CONFIG_KEY = "gravityAgentBridgeConfig";

export function isBlockedBridgeUrl() {
  return true;
}

export function normalizeBridgeConfig() {
  return {
    mode: "off",
    scope: "active-tab",
    idleDetachSec: 30,
    leasedTabIds: [],
    tunnelPref: {
      provider: "quick",
      customDomain: "",
      relayUrl: "",
      cfAccessEnabled: false,
      cfAccessClientIdHint: ""
    }
  };
}

export function createBridgeController({ chrome: chromeApi = globalThis.chrome } = {}) {
  function getState() {
    return {
      edition: EDITION,
      supported: false,
      extensionId: chromeApi?.runtime?.id || "",
      nativeHostName: NATIVE_HOST_NAME,
      panelOpen: false,
      panelWindowIds: [],
      nativeConnected: false,
      nativeLastError: "",
      config: normalizeBridgeConfig(),
      host: {
        daemonRunning: false,
        localUrl: "http://127.0.0.1:9229",
        publicUrl: "",
        provider: "quick",
        tunnelState: "cws-disabled",
        tunnelError: "",
        authToken: "",
        deviceSlug: "",
        updatedAt: 0
      },
      attachedTabs: [],
      pendingApprovals: [],
      recentActivity: []
    };
  }

  return {
    edition: EDITION,
    getState,
    async handleRpc() {
      throw new Error("CWS_EDITION_UNSUPPORTED: Agent Bridge requires the OSS Full Edition from GitHub.");
    },
    async handlePanelAction() {
      return getState();
    },
    onPanelLifecycleChange() {},
    async detachAllTabs() {}
  };
}
