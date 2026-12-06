const MAX_SIZE = 20 * 1024 * 1024; // 20 MB limit
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  file: null,
  docId: null,
  history: [],
  user: null,
  afterLogin: false,
};
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

async function api(path, body, method = "POST") {
  const headers = { "Content-Type": "application/json" };
  if (supa) {
    const { data } = await supa.auth.getSession();
    if (data.session)
      headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(
      'Cannot reach the ASKLY server. Start it with "npm start" and open http://localhost:3000.',
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

function renderMarkdown(src) {
  const esc = (s) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  let html = "",
    inList = false;
  for (const raw of src.split("\n")) {
    const line = raw.trim(),
      li = line.match(/^[-*•]\s+(.*)/);
    if (li) {
      if (!inList) {
        html += "<ul>";
        inList = true;
      }
      html += `<li>${inline(li[1])}</li>`;
      continue;
    }
    if (inList) {
      html += "</ul>";
      inList = false;
    }
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) html += `<h4>${inline(h[1])}</h4>`;
    else if (line) html += `<p>${inline(line)}</p>`;
  }
  return html + (inList ? "</ul>" : "");
}

function toggleTheme() {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("askly-theme", next);
}
$$(".theme-toggle").forEach((b) => b.addEventListener("click", toggleTheme));

const titles = {
  upload: "Upload",
  chat: "Chat with PDF",
  summary: "Summary & Notes",
};

function showView(id) {
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === id));
  window.scrollTo(0, 0);
}

function showSection(name) {
  // Chat and Summary need a document; otherwise send the user to Upload.
  if ((name === "chat" || name === "summary") && !state.file) name = "upload";
  $$("[data-section]").forEach((s) => (s.hidden = s.dataset.section !== name));
  $$(".side-nav button").forEach((b) =>
    b.classList.toggle(
      "active",
      b.dataset.nav === (name === "upload" ? "chat" : name),
    ),
  );
  $("#section-title").textContent =
    state.file && (name === "chat" || name === "summary")
      ? `${state.file.name} · ${titles[name]}`
      : titles[name];
  $("#sidebar").classList.remove("open");
}

function openApp(section = "upload") {

  if (!state.user) {
    state.afterLogin = true;
    openAuth("signin");
    return;
  }
  showView("app-view");
  showSection(section);
}

$$('[data-action="start"]').forEach((b) =>
  b.addEventListener("click", (e) => {
    e.preventDefault();
    openApp(state.file ? "chat" : "upload");
  }),
);
$$("[data-nav]").forEach((b) =>
  b.addEventListener("click", (e) => {
    e.preventDefault();
    b.dataset.nav === "home"
      ? showView("home-view")
      : showSection(b.dataset.nav);
  }),
);
$("#menu-btn").addEventListener("click", () =>
  $("#sidebar").classList.toggle("open"),
);

const fileInput = $("#file-input");
$$("[data-browse]").forEach((b) =>
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  }),
);
fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) handleFile(fileInput.files[0]);
  fileInput.value = "";
});

$$("[data-dropzone]").forEach((zone) => {
  ["dragenter", "dragover"].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      zone.classList.add("drag");
    }),
  );
  ["dragleave", "drop"].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      zone.classList.remove("drag");
    }),
  );
  zone.addEventListener("drop", (e) => {
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
});

const formatSize = (b) =>
  b < 1048576
    ? `${(b / 1024).toFixed(0)} KB`
    : `${(b / 1048576).toFixed(1)} MB`;

function showUploadError(msg) {
  openApp("upload");
  const el = $("#upload-error");
  el.textContent = msg;
  el.hidden = false;
  $("#progress").hidden = true;
}

function handleFile(file) {
  $("#upload-error").hidden = true;
  if (
    file.type !== "application/pdf" &&
    !file.name.toLowerCase().endsWith(".pdf")
  )
    return showUploadError(
      "That file is not a PDF. Choose a file ending in .pdf.",
    );
  if (file.size === 0)
    return showUploadError("This file is empty. Choose a different PDF.");
  if (file.size > MAX_SIZE)
    return showUploadError(
      `This file is ${formatSize(file.size)}. The limit is 20 MB.`,
    );

  openApp("upload");
  const progress = $("#progress"),
    fill = $("#progress-fill"),
    label = $("#progress-label");
  progress.hidden = false;
  fill.style.width = "0";
  label.textContent = "Reading file…";

  const reader = new FileReader();
  reader.onprogress = (e) => {
    if (e.lengthComputable) fill.style.width = `${(e.loaded / e.total) * 100}%`;
  };
  reader.onerror = () =>
    showUploadError("The file could not be read. Try uploading it again.");
  reader.onload = () => {
    const header = new TextDecoder().decode(
      new Uint8Array(reader.result).slice(0, 5),
    );
    if (header !== "%PDF-")
      return showUploadError(
        "This file looks corrupted or is not a real PDF. Try another file.",
      );
    processPdf(file, reader.result);
  };
  reader.readAsArrayBuffer(file);
}

async function processPdf(file, buffer) {
  const progress = $("#progress"),
    fill = $("#progress-fill"),
    label = $("#progress-label");
  try {
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) })
      .promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      pages.push({
        page: n,
        text: content.items
          .map((i) => i.str)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
      });
      fill.style.width = `${(n / pdf.numPages) * 100}%`;
      label.textContent = `Extracting text… page ${n} of ${pdf.numPages}`;
    }
    if (pages.reduce((sum, p) => sum + p.text.length, 0) < 50)
      throw new Error(
        "No readable text found. This PDF may be scanned images. ASKLY supports text-based PDFs only.",
      );
    label.textContent = "Preparing document…";
    const { docId } = await api("/api/upload", { filename: file.name, pages });
    if (state.docId)
      api(`/api/document/${state.docId}`, null, "DELETE").catch(() => {}); // drop the replaced document
    state.file = file;
    state.docId = docId;
    progress.hidden = true;
    setDocument(file, pdf.numPages);
    openApp("chat");
  } catch (e) {
    const msg =
      e.name === "PasswordException"
        ? "This PDF is password-protected. Remove the password and try again."
        : e.name === "InvalidPDFException"
          ? "This PDF is corrupted and cannot be read."
          : e.message;
    showUploadError(msg);
  }
}

function setDocument(file, pageCount) {
  $("#doc-name").textContent = file.name;
  $("#doc-meta").textContent =
    `${formatSize(file.size)} · ${pageCount} page${pageCount === 1 ? "" : "s"}`;
  $("#doc-card").hidden = false;
  resetChat();
  resetOutputs();
}

$("#remove-doc").addEventListener("click", () => {
  if (state.docId)
    api(`/api/document/${state.docId}`, null, "DELETE").catch(() => {});
  state.file = state.docId = null;
  $("#doc-card").hidden = true;
  resetChat();
  resetOutputs();
  showSection("upload");
});

const messages = $("#messages"),
  input = $("#chat-input");

function resetChat() {
  $$(".msg", messages).forEach((m) => m.remove());
  state.history = [];
  $("#suggestions").hidden = false;
  $("#chat-error").hidden = true;
}

function addMessage(text, role) {
  const m = document.createElement("div");
  m.className = `msg ${role}`;
  if (role === "ai") m.innerHTML = renderMarkdown(text);
  else m.textContent = text;
  if (role === "ai") {
    const c = document.createElement("button");
    c.className = "btn small copy";
    c.textContent = "Copy";
    c.onclick = () => copyText(text, c);
    m.append(c);
  }
  messages.append(m);
  messages.scrollTop = messages.scrollHeight;
  return m;
}

let sending = false;
async function sendMessage(text) {
  text = text.trim();
  const err = $("#chat-error");
  if (!text) {
    err.textContent = "Type a question before sending.";
    err.hidden = false;
    return;
  }
  if (sending || !state.docId) return;
  sending = true;
  $("#send-btn").disabled = true;
  err.hidden = true;
  $("#suggestions").hidden = true;
  addMessage(text, "user");
  input.value = "";
  input.style.height = "auto";
  const loader = document.createElement("div");
  loader.className = "msg ai";
  loader.innerHTML =
    '<div class="typing"><span></span><span></span><span></span></div>';
  messages.append(loader);
  messages.scrollTop = messages.scrollHeight;
  try {
    const { answer } = await api("/api/chat", {
      docId: state.docId,
      question: text,
      history: state.history,
    });
    loader.remove();
    addMessage(answer, "ai");
    state.history.push(
      { role: "user", content: text },
      { role: "assistant", content: answer },
    ); // keeps follow-up context
  } catch (e) {
    loader.remove();
    err.textContent = e.message;
    err.hidden = false;
  } finally {
    sending = false;
    $("#send-btn").disabled = false;
  }
}

$("#send-btn").addEventListener("click", () => sendMessage(input.value));
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage(input.value);
  }
});
input.addEventListener("input", () => {
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight}px`;
});
$$(".chip").forEach((c) =>
  c.addEventListener("click", () => sendMessage(c.textContent)),
);

let summaryLength = "medium";
$$("#length-seg button").forEach((b) =>
  b.addEventListener("click", () => {
    summaryLength = b.dataset.length;
    $$("#length-seg button").forEach((x) =>
      x.classList.toggle("active", x === b),
    );
  }),
);
$("#gen-summary").addEventListener("click", (e) =>
  generate("summarize", "#summary-out", e.currentTarget),
);
$("#gen-notes").addEventListener("click", (e) =>
  generate("notes", "#notes-out", e.currentTarget),
);

async function generate(kind, outSel, btn) {
  if (!state.docId) return;
  const out = $(outSel);
  btn.disabled = true;
  out.innerHTML =
    '<div class="typing"><span></span><span></span><span></span></div><p class="muted">Generating from your document…</p>';
  try {
    const { result } = await api(`/api/${kind}`, {
      docId: state.docId,
      length: summaryLength,
    });
    out.innerHTML = renderMarkdown(result);
  } catch (e) {
    out.innerHTML = "";
    const p = document.createElement("p");
    p.className = "error";
    p.textContent = e.message;
    out.append(p);
  } finally {
    btn.disabled = false;
  }
}
function resetOutputs() {
  $("#summary-out").innerHTML =
    '<p class="muted">Choose a length and select Generate.</p>';
  $("#notes-out").innerHTML =
    '<p class="muted">Select Generate to extract key points.</p>';
}

async function copyText(text, btn) {
  const old = btn.innerHTML;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = "Copied";
  } catch {
    btn.textContent = "Copy failed";
  }
  setTimeout(() => {
    btn.innerHTML = old;
    lucide.createIcons();
  }, 1500);
}
$$("[data-copy]").forEach((b) =>
  b.addEventListener("click", () =>
    copyText($("#" + b.dataset.copy).innerText, b),
  ),
);

$("#help-fab").addEventListener("click", () => $("#info-dialog").showModal());
$$("dialog").forEach((d) =>
  d.addEventListener("click", (e) => {
    if (e.target === d || e.target.closest("[data-close]")) d.close();
  }),
);

const cfg = window.ASKLY_CONFIG || {};
const supa =
  cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;
const authDialog = $("#auth-dialog");
let authMode = "signin";

function setAuthMode(mode) {
  authMode = mode;
  $$("#auth-tabs button").forEach((b) =>
    b.classList.toggle("active", b.dataset.mode === mode),
  );
  $("#auth-title").textContent =
    mode === "signin" ? "Sign in to ASKLY" : "Create your account";
  $("#auth-submit").textContent = mode === "signin" ? "Sign in" : "Sign up";
  $("#auth-password").autocomplete =
    mode === "signin" ? "current-password" : "new-password";
  $("#auth-error").hidden = true;
}
function openAuth(mode) {
  setAuthMode(mode);
  if (!authDialog.open) authDialog.showModal();
  $("#auth-email").focus();
}
$$("[data-auth]").forEach((b) =>
  b.addEventListener("click", () => {
    state.afterLogin = false;
    openAuth(b.dataset.auth);
  }),
);
$$("#auth-tabs button").forEach((b) =>
  b.addEventListener("click", () => setAuthMode(b.dataset.mode)),
);

$("#auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const note = $("#auth-error"),
    btn = $("#auth-submit");
  const show = (msg) => {
    note.textContent = msg;
    note.hidden = false;
  };
  const email = $("#auth-email").value.trim(),
    password = $("#auth-password").value;
  if (!supa)
    return show(
      "Sign-in is not set up yet. Add your Supabase URL and anon key to frontend/config.js.",
    );
  if (!email || !password) return show("Enter your email and password.");
  if (password.length < 6)
    return show("Password must be at least 6 characters.");
  note.hidden = true;
  btn.disabled = true;
  const { data, error } =
    authMode === "signin"
      ? await supa.auth.signInWithPassword({ email, password })
      : await supa.auth.signUp({ email, password });
  btn.disabled = false;
  if (error) return show(error.message);
  if (authMode === "signup" && !data.session)
    return show(
      "Account created. Check your email to confirm it, then sign in.",
    );
  authDialog.close();
  e.target.reset();
});

function renderAuth(user) {
  state.user = user || null;
  $("#auth-out").hidden = !!user;
  $("#auth-in").hidden = !user;
  if (user) {
    $("#user-email").textContent = user.email;
    if (state.afterLogin) {
      state.afterLogin = false;
      if (authDialog.open) authDialog.close();
      openApp("upload");
    }
  } else if ($("#app-view").classList.contains("active")) {
    // signed out while inside the dashboard
    state.file = state.docId = null;
    $("#doc-card").hidden = true;
    resetChat();
    resetOutputs();
    showView("home-view");
  }
}
renderAuth(null);
if (supa) {
  supa.auth.getSession().then(({ data }) => renderAuth(data.session?.user));
  supa.auth.onAuthStateChange((_event, session) => renderAuth(session?.user));
}
$("#sign-out").addEventListener("click", () => supa && supa.auth.signOut());

lucide.createIcons();
