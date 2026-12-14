
const API = window.RESOLVEDESK_API || "http://127.0.0.1:8000";

let token = localStorage.getItem("rd_token");
let currentUser = JSON.parse(localStorage.getItem("rd_user") || "null");
let tickets = [];
let articles = [];
let activeView = "dashboard";
let statusChart = null;
let priorityChart = null;
let authMode = "login";

const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2600);
}

async function api(path, options = {}) {
  const headers = {"Content-Type":"application/json", ...(options.headers || {})};
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(API + path, {...options, headers});
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && token) logout(false);
    throw new Error(data.detail || "Something went wrong");
  }
  return data;
}

function setAuthMode(mode) {
  authMode = mode;
  $("login-tab").classList.toggle("active", mode === "login");
  $("register-tab").classList.toggle("active", mode === "register");
  $("name-field").classList.toggle("hidden", mode !== "register");
  $("name-field").querySelector("input").required = mode === "register";
  $("auth-title").textContent = mode === "login" ? "Welcome back" : "Create your account";
  $("auth-subtitle").textContent = mode === "login"
    ? "Sign in to access your support workspace."
    : "Register as an employee to raise IT requests.";
  $("auth-submit").textContent = mode === "login" ? "Sign in" : "Create employee account";
  $("auth-error").textContent = "";
}

$("login-tab").addEventListener("click", () => setAuthMode("login"));
$("register-tab").addEventListener("click", () => setAuthMode("register"));

$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = {
    email:form.get("email"),
    password:form.get("password")
  };

  if (authMode === "register") payload.name = form.get("name");

  $("auth-submit").disabled = true;
  $("auth-error").textContent = "";

  try {
    const result = await api(
      authMode === "login" ? "/api/auth/login" : "/api/auth/register",
      {method:"POST", body:JSON.stringify(payload)}
    );
    saveSession(result);
  } catch (error) {
    $("auth-error").textContent = error.message;
  } finally {
    $("auth-submit").disabled = false;
  }
});

function saveSession(result) {
  token = result.token;
  currentUser = result.user;
  localStorage.setItem("rd_token", token);
  localStorage.setItem("rd_user", JSON.stringify(currentUser));
  showApp();
}

function logout(showMessage = true) {
  token = null;
  currentUser = null;
  localStorage.removeItem("rd_token");
  localStorage.removeItem("rd_user");
  $("app-screen").classList.add("hidden");
  $("auth-screen").classList.remove("hidden");
  if (showMessage) toast("You have signed out.");
}

$("logout-btn").addEventListener("click", () => logout());

function showApp() {
  if (!token || !currentUser) {
    $("auth-screen").classList.remove("hidden");
    $("app-screen").classList.add("hidden");
    return;
  }

  $("auth-screen").classList.add("hidden");
  $("app-screen").classList.remove("hidden");
  $("user-name").textContent = currentUser.name;
  $("user-role").textContent = currentUser.role === "admin" ? "Administrator" : "Employee";
  $("user-avatar").textContent = currentUser.name.slice(0,2).toUpperCase();

  const admin = currentUser.role === "admin";
  $("navigation").innerHTML = `
    <button class="nav-item active" data-view="dashboard"><span>▦</span> Overview</button>
    <button class="nav-item" data-view="tickets"><span>▤</span> ${admin ? "All tickets" : "My tickets"}</button>
    <button class="nav-item" data-view="knowledge"><span>▧</span> Knowledge base</button>
  `;

  $("new-ticket-btn").classList.toggle("hidden", admin);
  $("welcome-title").textContent = `Welcome, ${currentUser.name}`;
  $("welcome-description").textContent = admin
    ? "Monitor incoming requests and manage your IT support desk."
    : "Raise support requests and follow their progress here.";
  $("recent-heading").textContent = admin ? "Recent tickets" : "Your recent tickets";

  $("navigation").querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", () => navigate(button.dataset.view));
  });

  navigate("dashboard");
}

function navigate(view) {
  activeView = view;
  document.querySelectorAll(".view").forEach(el => el.classList.add("hidden"));
  $(`${view}-view`).classList.remove("hidden");

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle("active", button.dataset.view === view);
  });

  const titles = {dashboard:"Overview",tickets:currentUser.role === "admin" ? "All tickets" : "My tickets",knowledge:"Knowledge base"};
  $("page-title").textContent = titles[view];
  $("crumb").textContent = titles[view].toUpperCase();

  if (view === "dashboard" || view === "tickets") loadTickets();
  if (view === "knowledge") loadKnowledge();
}

document.addEventListener("click", event => {
  const go = event.target.closest("[data-go]");
  if (go) navigate(go.dataset.go);

  const close = event.target.closest("[data-close]");
  if (close) $(close.dataset.close).classList.add("hidden");
});

$("new-ticket-btn").addEventListener("click", () => {
  $("ticket-form").reset();
  $("ticket-modal").classList.remove("hidden");
});

$("ticket-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());

  try {
    const result = await api("/api/tickets", {
      method:"POST",
      body:JSON.stringify(payload)
    });
    $("ticket-modal").classList.add("hidden");
    toast(`Ticket ${result.ticket_no} submitted successfully.`);
    await loadTickets();
    navigate("tickets");
  } catch (error) {
    toast(error.message);
  }
});

async function loadTickets() {
  try {
    tickets = await api("/api/tickets");
    renderTickets();
    if (activeView === "dashboard") {
      if (currentUser.role === "admin") await loadAdminDashboard();
      else renderEmployeeDashboard();
    }
  } catch (error) {
    toast(error.message);
  }
}

function renderTickets() {
  const recent = [...tickets].slice(0,5);
  $("recent-table").innerHTML = recent.length ? recent.map(ticket => `
    <tr data-ticket="${ticket.id}">
      <td class="ticket-link">${esc(ticket.ticket_no)}</td>
      <td>${esc(ticket.employee)}</td>
      <td>${esc(ticket.category)}</td>
      <td><span class="pill p-${esc(ticket.priority)}">${esc(ticket.priority)}</span></td>
      <td><span class="pill s-${ticket.status.replaceAll(" ","-")}">${esc(ticket.status)}</span></td>
    </tr>
  `).join("") : `<tr><td colspan="5" class="empty">No tickets yet.</td></tr>`;

  renderTicketTable();
  document.querySelectorAll("[data-ticket]").forEach(row => {
    row.addEventListener("click", () => openTicket(Number(row.dataset.ticket)));
  });
}

function renderTicketTable() {
  const search = ($("ticket-search").value || "").toLowerCase();
  const status = $("status-filter").value;
  const priority = $("priority-filter").value;

  const filtered = tickets.filter(ticket => {
    const matchesSearch = [
      ticket.ticket_no,ticket.title,ticket.employee,ticket.category,
      ticket.assigned_team || "",ticket.assigned_agent || ""
    ].join(" ").toLowerCase().includes(search);

    return matchesSearch &&
      (status === "All" || ticket.status === status) &&
      (priority === "All" || ticket.priority === priority);
  });

  $("tickets-table").innerHTML = filtered.length ? filtered.map(ticket => `
    <tr data-ticket="${ticket.id}">
      <td class="ticket-link">${esc(ticket.ticket_no)}</td>
      <td>${esc(ticket.employee)}</td>
      <td>${esc(ticket.category)}</td>
      <td><span class="pill p-${esc(ticket.priority)}">${esc(ticket.priority)}</span></td>
      <td>${esc(ticket.assigned_team || "Unassigned")}</td>
      <td><span class="pill s-${ticket.status.replaceAll(" ","-")}">${esc(ticket.status)}</span></td>
      <td class="${ticket.overdue ? "sla-late" : "sla-ok"}">${ticket.overdue ? "Overdue" : "On track"}</td>
    </tr>
  `).join("") : `<tr><td colspan="7" class="empty">No matching tickets found.</td></tr>`;

  $("tickets-table").querySelectorAll("[data-ticket]").forEach(row => {
    row.addEventListener("click", () => openTicket(Number(row.dataset.ticket)));
  });
}

["ticket-search","status-filter","priority-filter"].forEach(id => {
  $(id).addEventListener("input", renderTicketTable);
});

function renderEmployeeDashboard() {
  $("stat-total").textContent = tickets.length;
  $("stat-open").textContent = tickets.filter(t => ["Open","Assigned"].includes(t.status)).length;
  $("stat-progress").textContent = tickets.filter(t => ["In Progress","Escalated"].includes(t.status)).length;
  $("stat-resolved").textContent = tickets.filter(t => ["Resolved","Closed"].includes(t.status)).length;
  $("stat-overdue").textContent = tickets.filter(t => t.overdue).length;
  $("content-grid").classList.add("hidden");
}

async function loadAdminDashboard() {
  try {
    const data = await api("/api/admin/dashboard");

    $("stat-total").textContent = data.total;
    $("stat-open").textContent = data.by_status.Open + data.by_status.Assigned;
    $("stat-progress").textContent = data.by_status["In Progress"] + data.by_status.Escalated;
    $("stat-resolved").textContent = data.resolved;
    $("stat-overdue").textContent = data.overdue;

    $("content-grid").classList.remove("hidden");

    if (statusChart) statusChart.destroy();
    if (priorityChart) priorityChart.destroy();

    statusChart = new Chart($("status-chart"), {
      type:"doughnut",
      data:{
        labels:Object.keys(data.by_status),
        datasets:[{data:Object.values(data.by_status),backgroundColor:["#7890ad","#547eae","#315f9f","#c64b4b","#55a17b","#9bbca7"],borderWidth:0}]
      },
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:"bottom",labels:{boxWidth:9,font:{size:10}}}}}
    });

    priorityChart = new Chart($("priority-chart"), {
      type:"bar",
      data:{
        labels:Object.keys(data.by_priority),
        datasets:[{data:Object.values(data.by_priority),backgroundColor:["#7ca78a","#d2aa60","#d47d70","#b94d4d"],borderRadius:6}]
      },
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,ticks:{precision:0}},x:{grid:{display:false}}}}
    });
  } catch (error) {
    toast(error.message);
  }
}

async function openTicket(id) {
  try {
    const ticket = await api(`/api/tickets/${id}`);
    $("detail-id").textContent = ticket.ticket_no;
    $("detail-title").textContent = ticket.title;

    const admin = currentUser.role === "admin";
    const comments = ticket.comments.length
      ? ticket.comments.map(comment => `
        <div class="activity-item">${esc(comment.message)}
          <small>${esc(comment.author)} · ${new Date(comment.created_at).toLocaleString()}</small>
        </div>`).join("")
      : `<p class="empty">No replies yet.</p>`;

    $("detail-content").innerHTML = `
      <div class="detail-meta">
        <div><small>Requester</small><b>${esc(ticket.employee)}</b></div>
        <div><small>Priority</small><b>${esc(ticket.priority)}</b></div>
        <div><small>Status</small><b>${esc(ticket.status)}</b></div>
        <div><small>Category</small><b>${esc(ticket.category)}</b></div>
        <div><small>Assigned team</small><b>${esc(ticket.assigned_team || "Unassigned")}</b></div>
        <div><small>Assigned agent</small><b>${esc(ticket.assigned_agent || "Unassigned")}</b></div>
        <div><small>Created</small><b>${new Date(ticket.created_at).toLocaleString()}</b></div>
        <div><small>SLA deadline</small><b>${new Date(ticket.due_at).toLocaleString()}</b></div>
        <div><small>SLA</small><b class="${ticket.overdue ? "sla-late" : "sla-ok"}">${ticket.overdue ? "Overdue" : "On track"}</b></div>
      </div>
      <h3>Description</h3>
      <div class="detail-description">${esc(ticket.description)}</div>
      ${admin ? `
        <div class="detail-controls">
          <label>Assign support team
            <select id="assign-team">
              <option value="">Unassigned</option>
              ${["IT Support","Network Support","Hardware Support","Software Support","Security Team","Access Management"].map(team => `<option ${ticket.assigned_team === team ? "selected" : ""}>${team}</option>`).join("")}
            </select>
          </label>
          <label>Assign agent
            <input id="assign-agent" value="${esc(ticket.assigned_agent || "")}" placeholder="Agent name">
          </label>
          <label>Update status
            <select id="update-status">
              ${["Open","Assigned","In Progress","Escalated","Resolved","Closed"].map(status => `<option ${ticket.status === status ? "selected" : ""}>${status}</option>`).join("")}
            </select>
          </label>
          <div class="form-actions"><button class="primary-btn" id="save-ticket">Save changes</button></div>
        </div>
      ` : ""}
      <h3>Conversation</h3>
      <div class="activity">${comments}</div>
      <form id="comment-form">
        <label>Add a reply
          <textarea name="message" required minlength="1" placeholder="Write an update or reply..."></textarea>
        </label>
        <div class="form-actions"><button class="primary-btn">Send reply</button></div>
      </form>
    `;

    $("detail-modal").classList.remove("hidden");

    $("comment-form").addEventListener("submit", async event => {
      event.preventDefault();
      const message = new FormData(event.currentTarget).get("message");
      try {
        await api(`/api/tickets/${id}/comments`, {
          method:"POST",body:JSON.stringify({message})
        });
        toast("Reply added.");
        $("detail-modal").classList.add("hidden");
        await loadTickets();
        await openTicket(id);
      } catch (error) {
        toast(error.message);
      }
    });

    if (admin) {
      $("save-ticket").addEventListener("click", async () => {
        try {
          await api(`/api/admin/tickets/${id}`, {
            method:"PATCH",
            body:JSON.stringify({
              assigned_team:$("assign-team").value,
              assigned_agent:$("assign-agent").value,
              status:$("update-status").value
            })
          });
          toast("Ticket updated.");
          $("detail-modal").classList.add("hidden");
          await loadTickets();
        } catch (error) {
          toast(error.message);
        }
      });
    }
  } catch (error) {
    toast(error.message);
  }
}

async function loadKnowledge() {
  try {
    articles = await api("/api/knowledge");
    renderKnowledge();
  } catch (error) {
    toast(error.message);
  }
}

function renderKnowledge() {
  const query = ($("knowledge-search").value || "").toLowerCase();
  const filtered = articles.filter(article =>
    `${article.title} ${article.category} ${article.body}`.toLowerCase().includes(query)
  );

  $("knowledge-list").innerHTML = filtered.length ? filtered.map(article => `
    <article class="article-card">
      <span class="pill s-Assigned">${esc(article.category)}</span>
      <h3>${esc(article.title)}</h3>
      <p>${esc(article.body)}</p>
    </article>
  `).join("") : `<p class="empty">No articles found.</p>`;
}

$("knowledge-search").addEventListener("input", renderKnowledge);

async function start() {
  if (!token || !currentUser) {
    showApp();
    return;
  }

  try {
    currentUser = await api("/api/me");
    localStorage.setItem("rd_user", JSON.stringify(currentUser));
    showApp();
  } catch {
    logout(false);
  }
}

start();
