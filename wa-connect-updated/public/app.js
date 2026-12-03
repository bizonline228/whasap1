let token = null, current = null, contactName = "Contact";
const $ = id => document.getElementById(id);

async function api(url, opts = {}) {
  const response = await fetch(url, {
    ...opts,
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token, ...opts.headers }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Erreur serveur");
  return data;
}

function showApp() {
  $("login").classList.add("hidden");
  $("app").classList.remove("hidden");
  loadConversations();
  refreshWhatsAppStatus();
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("password").value })
    });
    const data = await response.json();
    if (!response.ok || !data.token) throw new Error(data.error || "Connexion impossible");
    token = data.token;
    showApp();
  } catch (error) {
    $("loginError").textContent = error.message;
  }
});

$("logout").onclick = async () => {
  try { if (token) await api("/api/logout", { method: "POST" }); } catch {}
  token = null;
  current = null;
  $("app").classList.add("hidden");
  $("login").classList.remove("hidden");
};

async function loadConversations() {
  try {
    const rows = await api("/api/conversations");
    $("conversations").innerHTML = "";
    if (!rows.length) {
      $("conversations").innerHTML = '<p class="muted">Aucune conversation.</p>';
      return;
    }
    rows.forEach(conversation => {
      const el = document.createElement("div");
      el.className = "conversation" + (current === conversation.conversation_id ? " active" : "");
      el.innerHTML = "<b></b><small></small>";
      el.querySelector("b").textContent = conversation.contact_name;
      el.querySelector("small").textContent = conversation.last_message;
      el.onclick = () => openChat(conversation.conversation_id, conversation.contact_name);
      $("conversations").append(el);
    });
  } catch (error) { showNotice(error.message, true); }
}

async function openChat(id, name) {
  current = id;
  contactName = name;
  $("empty").classList.add("hidden");
  $("chatPanel").classList.remove("hidden");
  $("chatName").textContent = name;
  await loadMessages();
  await loadConversations();
}

async function loadMessages() {
  if (!current) return;
  const rows = await api("/api/messages/" + encodeURIComponent(current));
  $("messages").innerHTML = "";
  rows.forEach(message => {
    const el = document.createElement("div");
    el.className = "bubble " + (message.direction === "out" ? "out" : "");
    const body = document.createElement("div");
    body.textContent = message.body;
    const time = document.createElement("small");
    time.textContent = message.created_at;
    el.append(body, time);
    $("messages").append(el);
  });
  $("messages").scrollTop = $("messages").scrollHeight;
}

$("sendForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!current) return;
  const body = $("messageInput").value.trim();
  if (!body) return;
  $("sendButton").disabled = true;
  try {
    await api("/api/messages/" + encodeURIComponent(current), {
      method: "POST",
      body: JSON.stringify({ body, contactName })
    });
    $("messageInput").value = "";
    await loadMessages();
    await loadConversations();
  } catch (error) { showNotice(error.message, true); }
  finally { $("sendButton").disabled = false; }
});

$("demo").onclick = async () => {
  try {
    await api("/api/demo", { method: "POST", body: "{}" });
    await loadConversations();
    await openChat("demo-contact", "Contact de démonstration");
  } catch (error) { showNotice(error.message, true); }
};

function showNotice(message, isError = false) {
  const box = $("actionNotice");
  box.textContent = message;
  box.classList.toggle("error", isError);
  box.classList.remove("hidden");
  window.setTimeout(() => box.classList.add("hidden"), 6000);
}

function renderWhatsAppStatus(data) {
  const wa = data.whatsapp || {};
  const label = {
    connected: "WhatsApp connecté",
    awaiting_scan: "En attente du scan du QR code",
    connecting: "Connexion en cours…",
    logged_out: "Compte déconnecté",
    error: "Erreur de connexion",
    disconnected: "WhatsApp non connecté"
  }[wa.state] || "WhatsApp non connecté";
  $("waState").textContent = label;
  $("waState").className = "wa-state " + (wa.connected ? "online" : "");
  $("connectWhatsApp").classList.toggle("hidden", wa.connected);
  $("disconnectWhatsApp").classList.toggle("hidden", !wa.connected && !wa.qr);
  $("qrWrap").classList.toggle("hidden", !wa.qr);
  if (wa.qr) $("qrImage").src = wa.qr;
  $("qrHelp").textContent = wa.qr
    ? "Sur ton téléphone secondaire, ouvre WhatsApp > Appareils connectés > Connecter un appareil, puis scanne ce QR code."
    : "";
  if (wa.error) showNotice(wa.error, true);
  $("prototypeNotice").classList.toggle("hidden", wa.connected);
}

async function refreshWhatsAppStatus() {
  if (!token) return;
  try { renderWhatsAppStatus(await api("/api/status")); }
  catch (error) { showNotice(error.message, true); }
}

$("connectWhatsApp").onclick = async () => {
  $("connectWhatsApp").disabled = true;
  try {
    await api("/api/whatsapp/connect", { method: "POST", body: "{}" });
    await refreshWhatsAppStatus();
  } catch (error) { showNotice(error.message, true); }
  finally { $("connectWhatsApp").disabled = false; }
};

$("disconnectWhatsApp").onclick = async () => {
  if (!window.confirm("Déconnecter et supprimer la session WhatsApp enregistrée sur ce serveur ?")) return;
  try {
    await api("/api/whatsapp/disconnect", { method: "POST", body: "{}" });
    await refreshWhatsAppStatus();
    showNotice("Session WhatsApp déconnectée.");
  } catch (error) { showNotice(error.message, true); }
};

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
window.setInterval(() => {
  if (token) {
    refreshWhatsAppStatus();
    if (current) loadMessages().catch(() => {});
    loadConversations();
  }
}, 5000);
