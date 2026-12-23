(function () {
  var ROLE_LABEL = { EXECUTIVE: "Руководитель", ANALYST: "Аналитик", PROJECT_OFFICE: "Офис проекта", OPERATOR: "Оператор", ADMIN: "Администратор" };
  var ROLES = Object.keys(ROLE_LABEL);

  var esc = window.escHtml; // общий хелпер, см. util.js

  function renderProfile() {
    var user = Auth.getUser();
    if (!user) return;
    document.getElementById("profileName").textContent = user.name || "—";
    document.getElementById("profileEmail").textContent = user.email || "—";
    document.getElementById("profileRole").textContent = ROLE_LABEL[user.role] || user.role || "—";
  }

  document.getElementById("logoutBtn").addEventListener("click", function () {
    if (confirm("Выйти из системы?")) Auth.logout();
  });

  function syncThemeButtons() {
    var current = document.documentElement.getAttribute("data-theme") || "light";
    Array.prototype.forEach.call(document.querySelectorAll("[data-theme-option]"), function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-theme-option") === current);
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-theme-option]"), function (btn) {
    btn.addEventListener("click", function () {
      var theme = btn.getAttribute("data-theme-option");
      document.documentElement.setAttribute("data-theme", theme);
      localStorage.setItem("vmeste-theme", theme);
      syncThemeButtons();
    });
  });
  syncThemeButtons();

  async function loadUsers() {
    var apiWarning = document.getElementById("apiWarning");
    try {
      var res = await Auth.apiFetch("/users");
      if (!res.ok) return;
      var users = await res.json();
      document.getElementById("usersTableBody").innerHTML = users
        .map(function (u) {
          var options = ROLES.map(function (r) { return '<option value="' + r + '"' + (r === u.role ? " selected" : "") + ">" + ROLE_LABEL[r] + "</option>"; }).join("");
          return (
            "<tr><td><strong>" + esc(u.name) + "</strong></td><td>" + esc(u.email) + '</td><td><select class="select" data-user-id="' + u.id + '" style="max-width:220px">' + options + "</select></td></tr>"
          );
        })
        .join("");
      Array.prototype.forEach.call(document.querySelectorAll("[data-user-id]"), function (select) {
        select.addEventListener("change", async function () {
          await Auth.apiFetch("/users/" + select.getAttribute("data-user-id") + "/role", { method: "PATCH", body: { role: select.value } });
        });
      });
    } catch (e) {
      if (apiWarning) {
        document.getElementById("apiWarningUrl").textContent = window.API_BASE;
        apiWarning.style.display = "block";
      }
    }
  }

  function renderNavToggles() {
    var container = document.getElementById("navTogglesList");
    if (!container || !window.Prefs) return;
    var hidden = Prefs.getHiddenNavIds();
    container.innerHTML = Prefs.NAV_ITEMS.map(function (item) {
      return (
        '<div class="toggle-row"><label for="nav-' + item.id + '">' + esc(item.label) + "</label>" +
        '<input type="checkbox" id="nav-' + item.id + '" data-nav-toggle="' + item.id + '"' +
        (hidden.indexOf(item.id) === -1 ? " checked" : "") + " /></div>"
      );
    }).join("");
    Array.prototype.forEach.call(container.querySelectorAll("[data-nav-toggle]"), function (cb) {
      cb.addEventListener("change", function () {
        var id = cb.getAttribute("data-nav-toggle");
        var current = Prefs.getHiddenNavIds();
        var pos = current.indexOf(id);
        if (cb.checked && pos !== -1) current.splice(pos, 1);
        if (!cb.checked && pos === -1) current.push(id);
        Prefs.setHiddenNavIds(current);
      });
    });
  }

  function renderWidgetToggles() {
    var container = document.getElementById("widgetTogglesList");
    if (!container || !window.Prefs) return;
    var prefs = Prefs.getDashboardPrefs();
    container.innerHTML = Prefs.DASHBOARD_WIDGETS.map(function (w) {
      return (
        '<div class="toggle-row"><label for="widget-' + w.id + '">' + esc(w.label) + "</label>" +
        '<input type="checkbox" id="widget-' + w.id + '" data-widget-toggle="' + w.id + '"' +
        (prefs.hidden.indexOf(w.id) === -1 ? " checked" : "") + " /></div>"
      );
    }).join("");
    Array.prototype.forEach.call(container.querySelectorAll("[data-widget-toggle]"), function (cb) {
      cb.addEventListener("change", function () {
        var id = cb.getAttribute("data-widget-toggle");
        var current = Prefs.getDashboardPrefs();
        var pos = current.hidden.indexOf(id);
        if (cb.checked && pos !== -1) current.hidden.splice(pos, 1);
        if (!cb.checked && pos === -1) current.hidden.push(id);
        Prefs.setDashboardPrefs(current);
      });
    });
  }

  function formatTime(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  async function loadContacts() {
    var tbody = document.getElementById("contactsTableBody");
    try {
      var res = await Auth.apiFetch("/contacts");
      if (!res.ok) return;
      var contacts = await res.json();
      if (contacts.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="footer-note">Справочник пока пуст.</td></tr>';
        return;
      }
      tbody.innerHTML = contacts
        .map(function (c) {
          return (
            "<tr><td><strong>" + esc(c.fullName) + "</strong></td><td>" + esc(c.position || "—") + "</td><td>" + esc(c.email) +
            '</td><td><button type="button" class="btn btn-secondary" data-delete-contact="' + c.id + '" style="min-height:32px;padding:0 12px">Удалить</button></td></tr>'
          );
        })
        .join("");
      Array.prototype.forEach.call(tbody.querySelectorAll("[data-delete-contact]"), function (btn) {
        btn.addEventListener("click", async function () {
          if (!confirm("Удалить контакт из справочника?")) return;
          await Auth.apiFetch("/contacts/" + btn.getAttribute("data-delete-contact"), { method: "DELETE" });
          loadContacts();
        });
      });
    } catch (e) {}
  }

  var addContactForm = document.getElementById("addContactForm");
  if (addContactForm) {
    addContactForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      var errorBox = document.getElementById("contactFormError");
      errorBox.style.display = "none";
      var payload = {
        fullName: document.getElementById("contactFullName").value.trim(),
        position: document.getElementById("contactPosition").value.trim() || undefined,
        email: document.getElementById("contactEmail").value.trim(),
      };
      try {
        var res = await Auth.apiFetch("/contacts", { method: "POST", body: payload });
        var data = await res.json();
        if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : JSON.stringify(data.error) || "Не удалось добавить контакт");
        addContactForm.reset();
        loadContacts();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.style.display = "block";
      }
    });
  }

  var MEETING_LABEL = { QUEUED: "в очереди", TRANSCRIBING: "распознавание речи", SUMMARIZING: "анализ Claude", DONE: "готово", FAILED: "ошибка" };

  async function loadTranscripts() {
    var container = document.getElementById("transcriptsList");
    if (!container) return;
    try {
      // Список отдаёт только метаданные, без полного transcriptText (см. комментарий
      // у GET /transcriber/jobs в backend) — до 50 полных расшифровок не тянутся по
      // сети при каждой загрузке страницы, только при разворачивании конкретной карточки.
      var res = await Auth.apiFetch("/transcriber/jobs");
      if (!res.ok) return;
      var jobs = await res.json();
      if (jobs.length === 0) {
        container.innerHTML = '<div class="footer-note">Пока нет ни одной обработанной записи.</div>';
        return;
      }
      container.innerHTML = jobs
        .map(function (j) {
          return (
            '<div class="transcript-card"><details data-job-id="' + j.id + '">' +
            "<summary><strong>" + esc(j.audioFileName) + "</strong> <span class=\"footer-note\">" +
            esc(j.meetingType || "Аудио") + " · " + formatTime(j.createdAt) + "</span></summary>" +
            '<div class="transcript-body" style="margin-top:12px"></div>' +
            "</details></div>"
          );
        })
        .join("");

      Array.prototype.forEach.call(container.querySelectorAll("details"), function (details) {
        var loaded = false;
        details.addEventListener("toggle", async function () {
          if (!details.open || loaded) return;
          loaded = true;
          var body = details.querySelector(".transcript-body");
          body.innerHTML = '<div class="footer-note">Загрузка...</div>';
          try {
            var jobRes = await Auth.apiFetch("/transcriber/jobs/" + details.getAttribute("data-job-id"));
            if (!jobRes.ok) throw new Error("bad status " + jobRes.status);
            var job = await jobRes.json();
            var len = (job.transcriptText || "").length;
            if (len > 0) {
              var summaryNote = details.querySelector("summary .footer-note");
              summaryNote.textContent += " (" + len.toLocaleString("ru-RU") + " символов)";
            }
            body.innerHTML = job.transcriptText
              ? '<span style="white-space:pre-wrap;overflow-wrap:anywhere;display:block">' + esc(job.transcriptText) + "</span>"
              : '<div class="footer-note">' + (job.status === "FAILED" ? "Обработка завершилась ошибкой." : "Расшифровка ещё не готова — статус: " + (MEETING_LABEL[job.status] || job.status) + ".") + "</div>";
          } catch (e) {
            loaded = false;
            body.innerHTML = '<div class="footer-note" style="color:#9E3D3D">Не удалось загрузить расшифровку.</div>';
          }
        });
      });
    } catch (e) {}
  }

  // --- Интеграции (Telegram-канал для автопубликации из СММщика) ---

  async function loadIntegrations() {
    var statusEl = document.getElementById("telegramStatus");
    var disconnectBtn = document.getElementById("telegramDisconnectBtn");
    var type = document.getElementById("telegramAuthor").value === "ALEXANDER" ? "TELEGRAM_ALEXANDER" : "TELEGRAM";
    try {
      var res = await Auth.apiFetch("/integrations");
      if (!res.ok) throw new Error("bad status");
      var integrations = await res.json();
      var telegram = integrations.find(function (i) { return i.type === type; });
      if (telegram) {
        statusEl.textContent = "Подключён: @" + telegram.botUsername + " → " + telegram.channelId + " (" + telegram.botTokenMasked + ")";
        statusEl.className = "footer-note";
        disconnectBtn.style.display = "";
      } else {
        statusEl.textContent = "Не подключён";
        statusEl.className = "footer-note";
        disconnectBtn.style.display = "none";
      }
    } catch (e) {
      statusEl.textContent = "Не удалось загрузить статус интеграций";
    }
  }

  async function loadInstagram() {
    var status = document.getElementById("instagramStatus");
    var button = document.getElementById("instagramDisconnect");
    var type = document.getElementById("instagramAuthor").value === "ALEXANDER" ? "INSTAGRAM_ALEXANDER" : "INSTAGRAM";
    try {
      var res = await Auth.apiFetch("/integrations");
      if (!res.ok) throw Error();
      var row = (await res.json()).find(function (i) { return i.type === type; });
      status.textContent = row ? "Подключён: @" + row.username : "Не подключён";
      button.style.display = row ? "" : "none";
      button.hidden = !row;
    } catch (e) { status.textContent = "Не удалось загрузить статус"; }
  }
  document.getElementById("instagramAuthor").addEventListener("change", loadInstagram);
  document.getElementById("instagramForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var error = document.getElementById("instagramError");
    var button = this.querySelector("button");
    button.disabled = true; error.textContent = "Проверяем аккаунт...";
    try {
      var res = await Auth.apiFetch("/integrations/instagram", { method: "POST", body: {
        author: document.getElementById("instagramAuthor").value,
        accessToken: document.getElementById("instagramToken").value.trim()
      }});
      var data = await res.json();
      if (!res.ok) throw Error(data.error || "Ошибка подключения");
      document.getElementById("instagramToken").value = "";
      error.textContent = ""; await loadInstagram();
    } catch (e) { error.textContent = e.message; } finally { button.disabled = false; }
  });
  document.getElementById("instagramDisconnect").addEventListener("click", async function () {
    if (!confirm("Отключить Instagram?")) return;
    var type = document.getElementById("instagramAuthor").value === "ALEXANDER" ? "INSTAGRAM_ALEXANDER" : "INSTAGRAM";
    await Auth.apiFetch("/integrations/" + type, { method: "DELETE" });
    loadInstagram();
  });

  var telegramForm = document.getElementById("telegramForm");
  if (telegramForm) {
    telegramForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      var errorBox = document.getElementById("telegramFormError");
      errorBox.style.display = "none";
      var submitBtn = telegramForm.querySelector("button[type=submit]");
      var payload = {
        author: document.getElementById("telegramAuthor").value,
        botToken: document.getElementById("telegramBotToken").value.trim(),
        channelId: document.getElementById("telegramChannelId").value.trim(),
      };
      submitBtn.disabled = true;
      submitBtn.textContent = "Проверяем токен...";
      try {
        var res = await Auth.apiFetch("/integrations/telegram", { method: "POST", body: payload });
        var data = await res.json();
        if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : JSON.stringify(data.error) || "Не удалось подключить канал");
        document.getElementById("telegramBotToken").value = "";
        loadIntegrations();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.style.display = "block";
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Подключить Telegram";
      }
    });
  }

  var telegramDisconnectBtn = document.getElementById("telegramDisconnectBtn");
  document.getElementById("telegramAuthor").addEventListener("change", loadIntegrations);
  if (telegramDisconnectBtn) {
    telegramDisconnectBtn.addEventListener("click", async function () {
      if (!confirm("Отключить Telegram-канал? Автопубликация из СММщика перестанет работать, пока не подключите заново.")) return;
      var type = document.getElementById("telegramAuthor").value === "ALEXANDER" ? "TELEGRAM_ALEXANDER" : "TELEGRAM";
      await Auth.apiFetch("/integrations/" + type, { method: "DELETE" });
      loadIntegrations();
    });
  }

  renderProfile();
  loadUsers();
  renderNavToggles();
  renderWidgetToggles();
  loadContacts();
  loadTranscripts();
  loadIntegrations();
  if (new URLSearchParams(location.search).get("instagram") === "ALEXANDER") {
    document.getElementById("instagramAuthor").value = "ALEXANDER";
  }
  loadInstagram();
  function field(id) { return document.getElementById("vk" + id); }
  var vk;
  async function vkRequest(action, body) {
    try {
      var response = await Auth.apiFetch("/integrations/vk/" + action, body ? {method:"POST",body:body} : {});
      var data = await response.json();
      if (!response.ok) throw Error(data.error || "Проверьте настройки ВК");
      vk = data;
      field("Status").textContent = (vk.owner ? "Стена vk.com/wall" + vk.owner : "ВК не подключён") +
        " · В очереди — " + vk.remaining + (vk.enabled ? " · Включено" : " · На паузе") +
        (vk.head && vk.head.error ? " · " + vk.head.error + ". Остановите очередь и проверьте стену." :
         vk.next > Date.now() ? " · Следующий пост не раньше " + new Date(vk.next).toLocaleString() : "");
      field("Toggle").hidden = !vk.owner;
      field("Toggle").textContent = vk.enabled ? "Приостановить" : "Запустить";
      field("Retry").hidden = field("Sent").hidden = vk.enabled || !vk.head || vk.head.state !== "blocked";
      if (vk.owner) field("Owner").value = vk.owner;
    } catch (e) { field("Status").textContent = "Не удалось обновить настройки ВК. " + e.message; }
  }
  field("Form").onsubmit = function(e) {
    e.preventDefault();
    vkRequest("config",{owner:Number(field("Owner").value),token:field("Token").value.trim()});
    field("Token").value = "";
  };
  field("Toggle").onclick = function() {
    if (vk.enabled || confirm("Запустить публикацию текстов Аркадия на vk.com/wall" + vk.owner + " каждые 48 часов?"))
      vkRequest("control",{owner:vk.owner,enabled:!vk.enabled});
  };
  field("Retry").onclick = function() { vkRequest("resolve",{id:vk.head.id,sent:false}); };
  field("Sent").onclick = function() { vkRequest("resolve",{id:vk.head.id,sent:true}); };
  vkRequest("status");
})();
