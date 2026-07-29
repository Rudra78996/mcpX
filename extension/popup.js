const elements = {
  autoPair: document.getElementById("autoPairBtn"),
  disconnect: document.getElementById("disconnectBtn"),
  docs: document.getElementById("docsBtn"),
  docsLink: document.getElementById("docsLinkBtn"),
  extensionVersion: document.getElementById("extensionVersion"),
  feedback: document.getElementById("feedback"),
  footerState: document.getElementById("footerState"),
  footerVersion: document.getElementById("footerVersion"),
  forgetPairing: document.getElementById("forgetPairingBtn"),
  form: document.getElementById("pairingForm"),
  github: document.getElementById("githubBtn"),
  pair: document.getElementById("pairBtn"),
  port: document.getElementById("portInput"),
  primaryAction: document.getElementById("primaryActionBtn"),
  privacy: document.getElementById("privacyBtn"),
  protocolVersion: document.getElementById("protocolVersion"),
  serverVersion: document.getElementById("serverVersion"),
  statusDot: document.getElementById("statusDot"),
  test: document.getElementById("testBtn"),
  toggleToken: document.getElementById("toggleTokenBtn"),
  token: document.getElementById("tokenInput"),
};

let currentState = {
  status: "Not configured",
  configured: false,
  port: 3000,
  hasPairingToken: false,
  reconnectAttempt: 0,
  maxReconnectAttempts: 5,
};

function stateClass(status) {
  return status.toLowerCase().replaceAll(" ", "-");
}

function setFeedback(message, kind = "") {
  elements.feedback.textContent = message;
  elements.feedback.className = `feedback ${kind}`.trim();
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (busy) button.textContent = label;
}

function render(state) {
  currentState = { ...currentState, ...state };
  const status = currentState.status || "Disconnected";
  const connected = status === "Connected";
  const inProgress = ["Connecting", "Pairing", "Reconnecting"].includes(status);
  const blocked = [
    "Authentication failed",
    "Incompatible version",
    "Server unavailable",
  ].includes(status);

  elements.statusDot.className = `status-dot ${stateClass(status)}`;
  elements.statusDot.title = status;

  if (document.activeElement !== elements.port) {
    elements.port.value = String(currentState.port || 3000);
  }
  elements.token.required = !currentState.hasPairingToken;
  elements.token.placeholder = currentState.hasPairingToken
    ? "Leave empty to keep saved token"
    : "Enter recovery token";

  elements.primaryAction.disabled = connected || inProgress;
  elements.primaryAction.className = `primary-button${
    connected ? " connected" : blocked ? " error" : ""
  }`;
  elements.primaryAction.textContent = connected
    ? "Browser connected"
    : status === "Reconnecting"
    ? `Reconnecting ${currentState.reconnectAttempt || 1}/${
        currentState.maxReconnectAttempts
      }...`
    : status === "Pairing"
    ? "Pairing..."
    : status === "Connecting"
    ? "Connecting..."
    : currentState.configured &&
      status !== "Authentication failed" &&
      status !== "Incompatible version"
    ? "Reconnect browser"
    : "Connect browser";

  elements.autoPair.disabled = connected || inProgress;
  elements.autoPair.textContent = currentState.configured
    ? "Discover and pair again"
    : "Discover and pair";
  elements.disconnect.classList.toggle("hidden", !(connected || inProgress));
  elements.forgetPairing.classList.toggle(
    "hidden",
    !currentState.configured
  );
  elements.test.disabled = !connected;

  elements.extensionVersion.textContent =
    currentState.extensionVersion || "—";
  elements.serverVersion.textContent = currentState.serverVersion || "—";
  elements.protocolVersion.textContent =
    currentState.serverProtocolVersion ??
    currentState.protocolVersion ??
    "—";
  elements.footerVersion.textContent = currentState.extensionVersion
    ? `v${currentState.extensionVersion}`
    : "v—";
  elements.footerState.textContent = connected
    ? "Ready"
    : inProgress
    ? "Connecting"
    : "Offline";
  elements.footerState.className = connected
    ? "ready"
    : inProgress
    ? "working"
    : "offline";
}

async function sendMessage(action, payload = {}) {
  const response = await chrome.runtime.sendMessage({ action, ...payload });
  if (!response) {
    throw new Error("The extension service worker did not respond");
  }
  return response;
}

function selectedPort() {
  const port = Number(elements.port.value || currentState.port || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Enter a valid port between 1 and 65535.");
  }
  return port;
}

async function pairAutomatically(button) {
  try {
    const port = selectedPort();
    setBusy(button, true, "Discovering...");
    setFeedback("");
    const response = await sendMessage("autoPair", { port });
    render(response);
    if (!response.success) {
      throw new Error(response.error || "Unable to find the local mcpX server");
    }
  } catch (error) {
    setFeedback(error.message || String(error), "error");
  } finally {
    render(currentState);
  }
}

async function connectToSavedServer(button) {
  setBusy(button, true, "Connecting...");
  setFeedback("");
  try {
    const response = await sendMessage("connect");
    render(response);
    if (!response.success) {
      throw new Error(response.error || "Unable to connect");
    }
  } catch (error) {
    setFeedback(error.message || String(error), "error");
  } finally {
    render(currentState);
  }
}

elements.primaryAction.addEventListener("click", async () => {
  const requiresPairing =
    !currentState.configured ||
    currentState.status === "Authentication failed" ||
    currentState.status === "Incompatible version";

  if (requiresPairing) {
    await pairAutomatically(elements.primaryAction);
  } else {
    await connectToSavedServer(elements.primaryAction);
  }
});

elements.autoPair.addEventListener("click", () =>
  pairAutomatically(elements.autoPair)
);

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setFeedback("");

  try {
    const port = selectedPort();
    const pairingToken = elements.token.value.trim();
    if (
      !currentState.hasPairingToken &&
      (pairingToken.length < 16 || pairingToken.length > 512)
    ) {
      throw new Error("The pairing token must contain 16–512 characters.");
    }

    setBusy(elements.pair, true, "Pairing...");
    const response = await sendMessage("pair", { port, pairingToken });
    render(response);
    if (!response.success) {
      throw new Error(response.error || "Unable to pair with this token");
    }
    elements.token.value = "";
  } catch (error) {
    setFeedback(error.message || String(error), "error");
  } finally {
    render(currentState);
  }
});

elements.forgetPairing.addEventListener("click", async () => {
  setFeedback("");
  try {
    const response = await sendMessage("forgetPairing");
    render(response);
    elements.token.value = "";
    setFeedback("Saved pairing removed.", "success");
  } catch (error) {
    setFeedback(error.message || String(error), "error");
  }
});

elements.disconnect.addEventListener("click", async () => {
  setFeedback("");
  try {
    const response = await sendMessage("disconnect");
    render(response);
    setFeedback("Automatic reconnection paused.", "success");
  } catch (error) {
    setFeedback(error.message || String(error), "error");
  }
});

elements.test.addEventListener("click", async () => {
  setBusy(elements.test, true, "Testing...");
  setFeedback("");
  try {
    const response = await sendMessage("testConnection");
    if (!response.success) {
      throw new Error(response.error || "Connection test failed");
    }
    setFeedback(`Connection healthy (${response.latencyMs} ms).`, "success");
  } catch (error) {
    setFeedback(error.message || String(error), "error");
  } finally {
    render(currentState);
  }
});

elements.toggleToken.addEventListener("click", () => {
  const showing = elements.token.type === "text";
  elements.token.type = showing ? "password" : "text";
  elements.toggleToken.textContent = showing ? "Show" : "Hide";
  elements.toggleToken.setAttribute(
    "aria-label",
    showing ? "Show pairing token" : "Hide pairing token"
  );
});

function openDocumentation() {
  chrome.tabs.create({
    url: "https://docs.mcpx.rudrx.cloud/docs/welcome",
    active: true,
  });
}

elements.docs.addEventListener("click", openDocumentation);
elements.docsLink.addEventListener("click", openDocumentation);

elements.privacy.addEventListener("click", () => {
  chrome.tabs.create({
    url: "https://mcpx.rudrx.cloud/privacy",
    active: true,
  });
});

elements.github.addEventListener("click", () => {
  chrome.tabs.create({
    url: "https://github.com/Rudra78996/mcpX",
    active: true,
  });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.action === "status") {
    render(message);
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  try {
    render(await sendMessage("getStatus"));
  } catch (error) {
    render({ status: "Server unavailable" });
    setFeedback(error.message || String(error), "error");
  }
});
