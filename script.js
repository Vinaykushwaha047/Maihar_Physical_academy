const STORAGE_KEY = "maihar_academy_data";

const defaultData = {
  users: [],
  attendance: {},
  notices: [],
  payments: [],
};

let data = loadData();
let currentUser = null;

const $ = (id) => document.getElementById(id);

function loadData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : JSON.parse(JSON.stringify(defaultData));
  } catch {
    return JSON.parse(JSON.stringify(defaultData));
  }
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function isTrainer() {
  return currentUser && currentUser.role === "trainer";
}

function studentsList() {
  return data.users.filter(
    (user) =>
      user.role === "student" &&
      (isTrainer() || String(user.id) === String(currentUser.id)),
  );
}

function money(amount) {
  return "₹" + Number(amount || 0).toLocaleString("en-IN");
}

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[char]),
  );
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.style.display = "block";

  setTimeout(() => {
    toast.style.display = "none";
  }, 2500);
}

function updateAvatar(imageId, initialsId, name, picture) {
  const image = $(imageId);
  const initials = $(initialsId);

  initials.textContent = (name || "").trim().charAt(0).toUpperCase() || "T";

  if (!picture) {
    image.hidden = true;
    image.removeAttribute("src");
    initials.hidden = false;
    return;
  }

  image.onerror = function () {
    image.hidden = true;
    initials.hidden = false;
  };

  image.src = picture;
  image.hidden = false;
  initials.hidden = true;
}

function renderProfile() {
  if (!currentUser) return;

  $("profileName").textContent = currentUser.name;
  $("profileRole").textContent = isTrainer() ? "Trainer" : "Student";

  updateAvatar(
    "profilePhoto",
    "profileInitials",
    currentUser.name,
    currentUser.profilePicture,
  );
}

// BACKEND CONNECTION

const API_URL = "https://maihar-physical-academy-1.onrender.com";
let authToken = localStorage.getItem("maihar_auth_token");

async function apiRequest(path, method = "GET", body = null) {
  const options = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
  };

  if (body !== null) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(`${API_URL}/api${path}`, options);

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error("Invalid server response.");
  }

  if (!response.ok || result.success === false) {
    throw new Error(result.message || "Request failed");
  }

  return result;
}

// AUTOMATIC LIVE SYNC

let liveSyncTimer = null;
let liveSyncInProgress = false;

async function refreshLiveData() {
  if (!authToken || !currentUser || document.hidden || liveSyncInProgress)
    return;
  if (document.querySelector("dialog[open]")) return;

  liveSyncInProgress = true;

  try {
    await loadBackendData();

    if (authToken && currentUser && !document.hidden) {
      renderProfile();
      renderAll();
    }
  } catch (error) {
    console.error("Live Sync Error:", error);
  } finally {
    liveSyncInProgress = false;
  }
}

function stopLiveSync() {
  if (liveSyncTimer !== null) {
    clearInterval(liveSyncTimer);
    liveSyncTimer = null;
  }
}

function startLiveSync() {
  stopLiveSync();

  if (!authToken || !currentUser || document.hidden) return;

  refreshLiveData();
  liveSyncTimer = setInterval(refreshLiveData, 10000);
}

document.addEventListener("visibilitychange", function () {
  if (document.hidden) {
    stopLiveSync();
  } else if (authToken && currentUser) {
    startLiveSync();
  }
});

// LOAD DATA FROM DATABASE

async function loadBackendData() {
  const profile = await apiRequest("/me");

  currentUser.id = profile.user.id;
  currentUser.name = profile.user.full_name;
  currentUser.username = profile.user.username;
  currentUser.phone = profile.user.phone || "";
  currentUser.role = profile.user.role;
  currentUser.profilePicture = profile.user.profile_picture || "";
  currentUser.totalFees = Number(profile.user.total_fees || 0);
  currentUser.paidFees = Number(profile.user.paid_fees || 0);

  const attendanceResult = await apiRequest("/attendance");
  const noticesResult = await apiRequest("/notices");
  const paymentsResult = await apiRequest("/payments");

  const studentsResult = isTrainer() ? await apiRequest("/students") : null;

  const users = isTrainer()
    ? studentsResult.students.map((student) => ({
        id: student.id,
        name: student.full_name,
        username: student.username,
        phone: student.phone || "",
        course: student.course || "",
        batch: student.batch || "",
        totalFees: Number(student.total_fees || 0),
        paidFees: Number(student.paid_fees || 0),
        role: "student",
      }))
    : [
        {
          id: profile.user.id,
          name: profile.user.full_name,
          username: profile.user.username,
          phone: profile.user.phone || "",
          totalFees: Number(profile.user.total_fees || 0),
          paidFees: Number(profile.user.paid_fees || 0),
          role: "student",
        },
      ];

  data.users = users;

  if (isTrainer()) {
    data.users.unshift(currentUser);
  }

  data.attendance = {};

  (attendanceResult.attendance || []).forEach((record) => {
    const date = String(record.attendance_date).slice(0, 10);

    if (!data.attendance[date]) {
      data.attendance[date] = {};
    }

    data.attendance[date][record.student_id] =
      record.status.charAt(0).toUpperCase() +
      record.status.slice(1).toLowerCase();
  });

  data.notices = (noticesResult.notices || []).map((notice) => ({
    id: notice.id,
    title: notice.title,
    body: notice.body,
    date: new Date(notice.created_at).toLocaleDateString("en-IN"),
    by: notice.trainer_name || "Academy Trainer",
  }));

  data.payments = paymentsResult.payments || [];
}

// LOGIN

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

$("loginForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  const loginButton = $("loginButton");
  const loginPage = $("loginPage");
  const loginCard = document.querySelector(".login-card");
  const loginError = $("loginError");

  if (loginButton.disabled) return;

  const username = $("username").value.trim();
  const password = $("password").value;

  loginError.textContent = "Verifying your details...";
  loginError.classList.remove("login-error-shake");
  loginError.classList.add("loading-status");

  loginButton.disabled = true;
  loginButton.classList.add("loading");
  loginButton.setAttribute("aria-busy", "true");
  loginButton.textContent = "Please wait...";

  try {
    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ username, password }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      loginError.textContent =
        result.message || "Incorrect username or password.";

      if (loginCard) {
        loginCard.classList.remove("login-error-shake");
        void loginCard.offsetWidth;
        loginCard.classList.add("login-error-shake");
      }

      return;
    }

    authToken = result.token;
    localStorage.setItem("maihar_auth_token", authToken);

    currentUser = {
      id: result.user.id,
      name: result.user.full_name,
      username: result.user.username,
      phone: result.user.phone || "",
      role: result.user.role,
      profilePicture: result.user.profile_picture || "",
      totalFees: Number(result.user.total_fees || 0),
      paidFees: Number(result.user.paid_fees || 0),
    };

    await loadBackendData();

    loginError.textContent = "Welcome to Maihar Physical Academy!";

    loginPage.classList.add("login-success");

    await wait(750);

    loginPage.classList.add("hidden");
    loginPage.classList.remove("login-success");
    $("app").classList.remove("hidden");

    closeMobileMenu();
    renderProfile();
    applyRoleVisibility();
    closeProfileActions();

    $("attendanceDate").value = today();

    showPage("dashboard");
    renderAll();
    startLiveSync();

  } catch (error) {
    console.error("Login Error:", error);

    loginError.textContent =
      error.message || "Backend connection failed.";

    if (loginCard) {
      loginCard.classList.remove("login-error-shake");
      void loginCard.offsetWidth;
      loginCard.classList.add("login-error-shake");
    }

  } finally {
    loginButton.disabled = false;
    loginButton.classList.remove("loading");
    loginButton.removeAttribute("aria-busy");
    loginButton.textContent = "Login";
    loginError.classList.remove("loading-status");
  }
});

function today() {
  const date = new Date();

  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);

  return localDate.toISOString().slice(0, 10);
}

function applyRoleVisibility() {
  document.querySelectorAll(".trainer-only").forEach((element) => {
    element.classList.toggle("hidden", !isTrainer());
  });
}

// LOGOUT

$("logoutBtn").addEventListener("click", function () {
  closeMobileMenu();
  closeProfileActions();
  stopLiveSync();

  authToken = null;
  localStorage.removeItem("maihar_auth_token");
  currentUser = null;

  data = JSON.parse(JSON.stringify(defaultData));

  $("app").classList.add("hidden");
  $("loginPage").classList.remove("hidden");

  $("loginForm").reset();
  $("loginError").textContent = "";

  pendingProfilePicture = null;
  removeProfilePicture = false;

  showToast("Logged out successfully.");
});

// TRAINER PROFILE

let pendingProfilePicture = null;
let removeProfilePicture = false;

function readProfilePicture(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () =>
      reject(new Error("The selected image could not be read."));

    reader.onload = () => {
      const image = new Image();

      image.onerror = () =>
        reject(new Error("The selected file is not a valid image."));

      image.onload = () => {
        try {
          const scale = Math.min(1, 320 / Math.max(image.width, image.height));

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));

          const context = canvas.getContext("2d");

          if (!context) {
            reject(new Error("This browser could not process the image."));
            return;
          }

          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.8));
        } catch {
          reject(new Error("The selected image could not be processed."));
        }
      };

      image.src = reader.result;
    };

    reader.readAsDataURL(file);
  });
}

function closeProfileActions() {
  $("profileActions").classList.add("hidden");
  $("profileAvatarButton").setAttribute("aria-expanded", "false");
}

$("profileAvatarButton").addEventListener("click", function () {
  if (!isTrainer()) return;

  const isOpen = !$("profileActions").classList.contains("hidden");

  $("profileActions").classList.toggle("hidden", isOpen);
  this.setAttribute("aria-expanded", String(!isOpen));
});

document.addEventListener("click", function (event) {
  if (!$("userProfile").contains(event.target)) {
    closeProfileActions();
  }
});

function openProfileEditor() {
  if (!isTrainer()) return;

  closeProfileActions();
  $("profileForm").reset();

  $("profileNameInput").value = currentUser.name;
  $("profileUsernameInput").value = currentUser.username;
  $("profilePhoneInput").value = currentUser.phone || "";

  pendingProfilePicture = null;
  removeProfilePicture = false;

  updateAvatar(
    "profilePhotoPreview",
    "profilePreviewInitials",
    currentUser.name,
    currentUser.profilePicture,
  );

  $("profileDialog").showModal();
}

$("editProfileBtn").addEventListener("click", openProfileEditor);

$("profilePhotoInput").addEventListener("change", async function () {
  if (!isTrainer()) return;

  const file = this.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    this.value = "";
    showToast("Choose an image file for the profile picture.");
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    this.value = "";
    showToast("Choose an image smaller than 5 MB.");
    return;
  }

  try {
    pendingProfilePicture = await readProfilePicture(file);
    removeProfilePicture = false;

    updateAvatar(
      "profilePhotoPreview",
      "profilePreviewInitials",
      $("profileNameInput").value,
      pendingProfilePicture,
    );
  } catch (error) {
    this.value = "";
    showToast(error.message);
  }
});

$("profileNameInput").addEventListener("input", function () {
  if (!pendingProfilePicture && !removeProfilePicture) {
    updateAvatar(
      "profilePhotoPreview",
      "profilePreviewInitials",
      this.value,
      currentUser.profilePicture,
    );
  } else if (removeProfilePicture) {
    updateAvatar(
      "profilePhotoPreview",
      "profilePreviewInitials",
      this.value,
      "",
    );
  }
});

$("removeProfilePhoto").addEventListener("click", function () {
  pendingProfilePicture = null;
  removeProfilePicture = true;
  $("profilePhotoInput").value = "";

  updateAvatar(
    "profilePhotoPreview",
    "profilePreviewInitials",
    $("profileNameInput").value,
    "",
  );
});

$("profileForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  if (!isTrainer()) return;

  const name = $("profileNameInput").value.trim();
  const username = $("profileUsernameInput").value.trim();
  const password = $("profilePasswordInput").value;
  const phone = $("profilePhoneInput").value.trim();

  if (!name || !username || (password && password.length < 4)) {
    showToast(
      "Enter a name, username, and a password of at least 4 characters.",
    );
    return;
  }

  const profileData = { name, username, phone };

  if (password) profileData.password = password;

  if (removeProfilePicture) {
    profileData.profilePicture = "";
  } else if (pendingProfilePicture) {
    profileData.profilePicture = pendingProfilePicture;
  }

  const submitButton = this.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;

  try {
    const result = await apiRequest("/profile", "PUT", profileData);

    currentUser.id = result.user.id;
    currentUser.name = result.user.full_name;
    currentUser.username = result.user.username;
    currentUser.phone = result.user.phone || "";
    currentUser.role = result.user.role;
    currentUser.profilePicture = result.user.profile_picture || "";
    currentUser.totalFees = Number(result.user.total_fees || 0);
    currentUser.paidFees = Number(result.user.paid_fees || 0);

    pendingProfilePicture = null;
    removeProfilePicture = false;

    $("profilePasswordInput").value = "";

    await loadBackendData();

    renderProfile();
    renderAll();

    $("profileDialog").close();
    showToast("Trainer profile updated successfully.");
  } catch (error) {
    console.error("Profile Update Error:", error);
    showToast(error.message || "Profile update failed.");
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

// NAVIGATION

function setMobileMenuOpen(isOpen) {
  $("appSidebar").classList.toggle("mobile-open", isOpen);
  $("sidebarOverlay").classList.toggle("active", isOpen);

  $("menuToggle").setAttribute("aria-expanded", isOpen);
  $("menuToggle").setAttribute(
    "aria-label",
    isOpen ? "Close menu" : "Open menu",
  );
}

function closeMobileMenu() {
  setMobileMenuOpen(false);
}

$("menuToggle").addEventListener("click", function () {
  setMobileMenuOpen(!$("appSidebar").classList.contains("mobile-open"));
});

$("sidebarClose").addEventListener("click", closeMobileMenu);
$("sidebarOverlay").addEventListener("click", closeMobileMenu);

document.addEventListener("keydown", function (event) {
  if (event.key === "Escape") {
    closeMobileMenu();
    closeProfileActions();
  }
});

function showPage(page) {
  const allowedPages = [
    "dashboard",
    "students",
    "attendance",
    "fees",
    "notifications",
    "contact",
  ];

  if (!allowedPages.includes(page)) return;
  if (page === "students" && !isTrainer()) return;

  document.querySelectorAll(".page").forEach((section) => {
    section.classList.remove("active-page");
  });

  $(page + "Page").classList.add("active-page");

  document.querySelectorAll(".nav-link").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  const titles = {
    dashboard: "Dashboard",
    students: "Student Management",
    attendance: "Attendance",
    fees: "Fees Details",
    notifications: "Notifications",
    contact: "Contact",
  };

  $("pageTitle").textContent = titles[page];
}

document.querySelectorAll(".nav-link").forEach((button) => {
  button.addEventListener("click", function () {
    showPage(this.dataset.page);
    renderAll();
    closeMobileMenu();
  });
});

// DASHBOARD

function renderDashboard() {
  const allStudents = data.users.filter((user) => user.role === "student");

  $("totalStudents").textContent = allStudents.length;
  $("totalNotices").textContent = data.notices.length;

  if (isTrainer()) {
    const totalPending = allStudents.reduce(
      (sum, student) =>
        sum +
        Math.max(
          0,
          Number(student.totalFees || 0) - Number(student.paidFees || 0),
        ),
      0,
    );

    const todayAttendance = data.attendance[today()] || {};

    const presentCount = Object.values(todayAttendance).filter(
      (status) => status === "Present",
    ).length;

    $("dashboardAttendance").textContent = presentCount + " Present";
    $("dashboardPending").textContent = money(totalPending);
  } else {
    const student = currentUser;
    const status = data.attendance[today()]?.[student.id] || "—";

    $("dashboardAttendance").textContent = status;

    $("dashboardPending").textContent = money(
      Math.max(
        0,
        Number(student.totalFees || 0) - Number(student.paidFees || 0),
      ),
    );
  }

  const notices = [...data.notices].reverse().slice(0, 3);

  $("dashboardNotices").innerHTML =
    notices.map(noticeHTML).join("") || "<p>No notifications available.</p>";
}

// PAYMENT HISTORY HELPERS

function studentHasPayment(studentId) {
  return data.payments.some(
    (payment) =>
      String(payment.student_id ?? payment.studentId) === String(studentId),
  );
}

function paymentValue(payment, ...keys) {
  for (const key of keys) {
    if (payment[key] !== undefined && payment[key] !== null) {
      return payment[key];
    }
  }
  return "";
}

function paymentDate(payment) {
  const value = paymentValue(
    payment,
    "created_at",
    "payment_date",
    "createdAt",
  );

  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString("en-IN");
}

function paymentReceiptNumber(payment) {
  return (
    paymentValue(payment, "receipt_number", "receiptNumber", "receipt_no") ||
    "—"
  );
}

// STUDENT MANAGEMENT

let editingStudentId = null;

function renderStudents() {
  if (!isTrainer()) return;

  const list = data.users.filter((user) => user.role === "student");

  $("studentsTable").innerHTML = list
    .map(
      (student) => `
    <tr>
      <td>${escapeHTML(student.name)}</td>
      <td>${escapeHTML(student.username)}</td>
      <td>${escapeHTML(student.phone || "—")}</td>
      <td>${money(student.totalFees)}</td>
      <td>${money(student.paidFees)}</td>
      <td>
        <button class="present" data-edit="${escapeHTML(student.id)}">
          Update
        </button>
        <button class="absent" data-delete="${escapeHTML(student.id)}">
          Delete
        </button>
      </td>
    </tr>
  `,
    )
    .join("");

  document.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", function () {
      const id = this.dataset.edit;

      const student = data.users.find(
        (user) => String(user.id) === String(id) && user.role === "student",
      );

      if (!student) return;

      editingStudentId = student.id;

      $("studentForm").reset();

      $("studentForm").elements.name.value = student.name || "";
      $("studentForm").elements.username.value = student.username || "";
      $("studentForm").elements.phone.value = student.phone || "";
      $("studentForm").elements.totalFees.value = student.totalFees || 0;

      const hasPayment = studentHasPayment(student.id);
      const totalFeesInput = $("studentForm").elements.totalFees;

      totalFeesInput.disabled = hasPayment;

      $("studentFeeHelp").textContent = hasPayment
        ? "Fees are locked because this student has received a payment."
        : "Total fees can be changed until the first payment is received.";

      $("studentDialogTitle").textContent = "Update Student";
      $("studentSubmitBtn").textContent = "Update Student";

      $("studentDialog").showModal();
    });
  });

  document.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", async function () {
      const id = this.dataset.delete;

      const student = data.users.find(
        (user) => String(user.id) === String(id) && user.role === "student",
      );

      if (!student) return;

      if (studentHasPayment(student.id)) {
        alert(
          "This student has payment receipts. Student cannot be deleted because payment history must be preserved.",
        );
        return;
      }

      if (!confirm(`Delete ${student.name}?`)) return;

      try {
        await apiRequest(`/students/${id}`, "DELETE");
        await loadBackendData();
        renderAll();
        showToast("Student deleted successfully.");
      } catch (error) {
        alert(error.message || "Unable to delete student.");
        console.error("Delete Student Error:", error);
      }
    });
  });
}

// ADD / UPDATE STUDENT

$("addStudentBtn").addEventListener("click", function () {
  if (!isTrainer()) return;

  editingStudentId = null;
  $("studentForm").reset();

  $("studentForm").elements.totalFees.disabled = false;
  $("studentFeeHelp").textContent =
    "Total fees can be changed until the first payment is received.";

  $("studentDialogTitle").textContent = "Add New Student";
  $("studentSubmitBtn").textContent = "Save Student";

  $("studentDialog").showModal();
});

$("studentForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  if (!isTrainer()) return;

  const form = new FormData(this);

  const name = String(form.get("name") || "").trim();
  const username = String(form.get("username") || "")
    .trim()
    .toLowerCase();
  const password = String(form.get("password") || "");
  const phone = String(form.get("phone") || "").trim();
  const isEditing = editingStudentId !== null;

  const student = isEditing
    ? data.users.find((user) => String(user.id) === String(editingStudentId))
    : null;

  const hasPayment = student ? studentHasPayment(student.id) : false;

  const totalFees = hasPayment
    ? Number(student.totalFees || 0)
    : Number(form.get("totalFees"));

  if (
    !name ||
    !username ||
    (!isEditing && password.length < 8) ||
    (password && password.length < 8) ||
    !Number.isFinite(totalFees) ||
    totalFees < 0
  ) {
    alert(
      "Please enter valid details. Password must be at least 8 characters when provided.",
    );
    return;
  }

  const studentData = {
    name,
    username,
    phone,
    totalFees,
  };

  if (password) {
    studentData.password = password;
  }

  try {
    if (isEditing) {
      await apiRequest(`/students/${editingStudentId}`, "PUT", studentData);
    } else {
      await apiRequest("/students", "POST", studentData);
    }

    this.reset();
    $("studentDialog").close();

    editingStudentId = null;

    await loadBackendData();
    renderAll();

    showToast(
      isEditing
        ? "Student updated successfully."
        : "Student added successfully.",
    );
  } catch (error) {
    alert(error.message || "Unable to save student.");
    console.error("Student Save Error:", error);
  }
});

$("studentDialog").addEventListener("close", function () {
  $("studentForm").elements.totalFees.disabled = false;
});

// ATTENDANCE

$("attendanceDate").addEventListener("change", function () {
  renderAttendance();
});

function formatDateKey(year, month, day) {
  return [
    year,
    String(month + 1).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
}

function attendanceDayStatus(date, students) {
  const statuses = students.map(
    (student) => data.attendance[date]?.[student.id],
  );

  const presentCount = statuses.filter((status) => status === "Present").length;
  const absentCount = statuses.filter((status) => status === "Absent").length;

  if (absentCount) {
    return {
      className: "absent",
      label: `${presentCount} present, ${absentCount} absent`,
    };
  }

  if (presentCount) {
    return {
      className: "present",
      label: `${presentCount} present`,
    };
  }

  return {
    className: "",
    label: "No attendance recorded",
  };
}

function renderAttendanceCalendar(students) {
  const selectedDate = $("attendanceDate").value || today();
  const [year, month] = selectedDate.split("-").map(Number);

  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();

  const monthName = firstDay.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  const calendar = $("attendanceCalendar");
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  $("attendanceMonth").textContent = monthName;

  calendar.innerHTML = weekdays
    .map((day) => `<span class="calendar-weekday">${day}</span>`)
    .join("");

  for (let blank = 0; blank < firstDay.getDay(); blank++) {
    calendar.insertAdjacentHTML(
      "beforeend",
      '<span class="calendar-empty"></span>',
    );
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = formatDateKey(year, month - 1, day);
    const status = attendanceDayStatus(date, students);

    const isToday = date === today();
    const isSelected = date === selectedDate;

    const classes = [
      "calendar-day",
      status.className ? `calendar-day-${status.className}` : "",
      isToday ? "calendar-day-today" : "",
      isSelected ? "calendar-day-selected" : "",
    ]
      .filter(Boolean)
      .join(" ");

    calendar.insertAdjacentHTML(
      "beforeend",
      `
      <button type="button" class="${classes}"
        data-calendar-date="${date}"
        aria-label="${monthName} ${day}: ${status.label}"
        aria-pressed="${isSelected}"
        title="${status.label}">
        ${day}
      </button>
    `,
    );
  }

  calendar.querySelectorAll("[data-calendar-date]").forEach((button) => {
    button.addEventListener("click", function () {
      $("attendanceDate").value = this.dataset.calendarDate;
      renderAttendance();
    });
  });
}

function renderAttendance() {
  const date = $("attendanceDate").value || today();
  const students = studentsList();

  renderAttendanceCalendar(students);

  $("attendanceTable").innerHTML = students
    .map((student) => {
      const status = data.attendance[date]?.[student.id] || "Not marked";

      if (isTrainer()) {
        return `
        <tr>
          <td>${escapeHTML(student.name)}</td>
          <td>${escapeHTML(student.username)}</td>
          <td>
            <button
              class="${status === "Present" ? "present" : ""}"
              data-att="${escapeHTML(student.id)}"
              data-status="Present">
              Present
            </button>

            <button
              class="${status === "Absent" ? "absent" : ""}"
              data-att="${escapeHTML(student.id)}"
              data-status="Absent">
              Absent
            </button>
          </td>
        </tr>
      `;
      }

      return `
      <tr>
        <td>${escapeHTML(student.name)}</td>
        <td>${escapeHTML(student.username)}</td>
        <td>${escapeHTML(status)}</td>
      </tr>
    `;
    })
    .join("");

  document.querySelectorAll("[data-att]").forEach((button) => {
    button.addEventListener("click", async function () {
      if (!isTrainer()) return;

      const studentId = this.dataset.att;
      const status = this.dataset.status;

      try {
        await apiRequest("/attendance", "POST", {
          studentId: Number(studentId),
          date,
          status: status.toLowerCase(),
        });

        await loadBackendData();
        renderAll();

        showToast("Attendance updated successfully.");
      } catch (error) {
        alert(error.message || "Attendance update failed.");
        console.error("Attendance Error:", error);
      }
    });
  });
}

// FEES

function renderFees() {
  const students = studentsList();

  $("feesTable").innerHTML = students
    .map((student) => {
      const total = Number(student.totalFees || 0);
      const paid = Number(student.paidFees || 0);
      const remaining = Math.max(0, total - paid);

      return `
      <tr>
        <td>${escapeHTML(student.name)}</td>
        <td>${money(total)}</td>
        <td>${money(paid)}</td>
        <td>${money(remaining)}</td>
        <td>
          ${
            isTrainer()
              ? remaining > 0
                ? `<button data-receive-payment="${escapeHTML(
                    student.id,
                  )}">Receive Payment</button>`
                : "Paid"
              : "—"
          }
        </td>
      </tr>
    `;
    })
    .join("");

  document.querySelectorAll("[data-receive-payment]").forEach((button) => {
    button.addEventListener("click", function () {
      if (!isTrainer()) return;

      const student = data.users.find(
        (user) =>
          String(user.id) === String(this.dataset.receivePayment) &&
          user.role === "student",
      );

      if (!student) return;

      const remaining = Math.max(
        0,
        Number(student.totalFees || 0) - Number(student.paidFees || 0),
      );

      if (remaining <= 0) {
        showToast("This student's fees are already fully paid.");
        return;
      }

      $("paymentForm").reset();
      $("paymentStudentId").value = student.id;
      $("paymentStudentName").value = student.name;
      $("paymentRemaining").value = money(remaining);
      $("paymentAmount").max = remaining;
      $("paymentAmount").value = "";

      $("paymentDialog").showModal();
    });
  });

  renderReceipts();
}

// RECEIVE PAYMENT

// RECEIVE PAYMENT

$("paymentForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  if (!isTrainer()) return;

  const studentId = Number($("paymentStudentId").value);
  const amount = Number($("paymentAmount").value);
  const selectedMode = $("paymentMode").value;
  const mode = selectedMode.toLowerCase();

  const student = data.users.find(
    (user) => String(user.id) === String(studentId) && user.role === "student",
  );

  if (!student) {
    showToast("Student not found.");
    return;
  }

  const remaining = Math.max(
    0,
    Number(student.totalFees || 0) - Number(student.paidFees || 0),
  );

  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > remaining ||
    !["cash", "upi"].includes(mode)
  ) {
    showToast("Enter a valid payment amount.");
    return;
  }

  const submitButton = $("paymentSubmitBtn");
  submitButton.disabled = true;
  submitButton.textContent = "Processing...";

  // Open window during the user click so the browser
  // is less likely to block the receipt popup.
  const printWindow = window.open("", "_blank");

  try {
    await apiRequest("/payments", "POST", {
      studentId,
      amount,
      paymentMode: mode,
    });

    $("paymentDialog").close();

    await loadBackendData();
    renderAll();

    const matchingPayments = data.payments
      .filter(
        (payment) =>
          String(payment.student_id ?? payment.studentId) ===
            String(studentId) &&
          Number(payment.amount ?? payment.payment_amount) === amount,
      )
      .sort(
        (a, b) =>
          new Date(b.created_at || b.createdAt || 0) -
          new Date(a.created_at || a.createdAt || 0),
      );

    if (matchingPayments.length) {
      if (printWindow && !printWindow.closed) {
        downloadReceipt(matchingPayments[0], printWindow);
      } else {
        showToast("Payment received. Receipt is available in Payment History.");
      }
    } else {
      if (printWindow && !printWindow.closed) {
        printWindow.close();
      }

      showToast("Payment received. Check Payment History for the receipt.");
    }
  } catch (error) {
    if (printWindow && !printWindow.closed) {
      printWindow.close();
    }

    console.error("Payment Error:", error);
    alert(error.message || "Payment could not be saved.");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Receive Payment";
  }
});

// PAYMENT RECEIPTS

function renderReceipts() {
  const receipts = [...(data.payments || [])].reverse();

  if (!receipts.length) {
    $("receiptsList").innerHTML = `
      <tr><td colspan="6">No payment receipts available.</td></tr>
    `;
    return;
  }

  $("receiptsList").innerHTML = receipts
    .map((payment) => {
      const receiptNo = paymentReceiptNumber(payment);
      const studentName =
        paymentValue(payment, "student_name", "full_name", "studentName") ||
        "Student";

      const amount = paymentValue(payment, "amount", "payment_amount");
      const mode = String(
        paymentValue(payment, "mode", "payment_mode") || "—",
      ).toUpperCase();

      return `
      <tr>
        <td>${escapeHTML(receiptNo)}</td>
        <td>${escapeHTML(studentName)}</td>
        <td>${escapeHTML(paymentDate(payment))}</td>
        <td>${money(amount)}</td>
        <td>${escapeHTML(mode)}</td>
        <td>
          <button type="button" data-print-receipt="${escapeHTML(receiptNo)}">
            Download PDF
          </button>
        </td>
      </tr>
    `;
    })
    .join("");

  document.querySelectorAll("[data-print-receipt]").forEach((button) => {
    button.addEventListener("click", function () {
      const receipt = data.payments.find(
        (payment) =>
          String(paymentReceiptNumber(payment)) ===
          String(this.dataset.printReceipt),
      );

      if (receipt) {
        downloadReceipt(receipt);
      }
    });
  });
}


function downloadReceipt(payment, existingWindow = null) {
  const receiptNo = paymentReceiptNumber(payment);
  const studentName =
    paymentValue(payment, "student_name", "full_name", "studentName") ||
    "Student";

  const date = paymentDate(payment);
  const amount = Number(paymentValue(payment, "amount", "payment_amount") || 0);

  const mode = String(
    paymentValue(payment, "mode", "payment_mode") || "—",
  ).toUpperCase();

  const totalFees = Number(
    paymentValue(payment, "total_fees", "totalFees") || 0,
  );

  const previousPaid = Number(
    paymentValue(payment, "previous_paid", "previousPaid") || 0,
  );

  const remaining = Number(
    paymentValue(
      payment,
      "balance_after",
      "balanceAfter",
      "remaining_balance",
    ) || 0,
  );

  const newPaid = previousPaid + amount;

  const printWindow = existingWindow || window.open("", "_blank");

  if (!printWindow) {
    alert("Please allow pop-ups to print or save the receipt.");
    return;
  }

  const logoURL = new URL(
    "academy-logo.png",
    window.location.href,
  ).href;

  const signatureURL = new URL(
    "maihar-trainer-signature.png",
    window.location.href,
  ).href;

  const receiptHTML = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Fee Receipt - ${escapeHTML(receiptNo)}</title>

      <style>
        * {
          box-sizing: border-box;
        }

        body {
          font-family: Arial, sans-serif;
          background: #f4f4f4;
          padding: 25px;
          color: #222;
        }

        .receipt {
          max-width: 650px;
          margin: 20px auto;
          background: white;
          padding: 30px;
          border: 1px solid #ddd;
        }

        .header {
          text-align: center;
          border-bottom: 2px solid #6c4ce4;
          padding-bottom: 15px;
          margin-bottom: 20px;
        }

        .brand-logo {
          width: 68px;
          height: 68px;
          object-fit: cover;
          display: block;
          margin: 0 auto 10px;
          border-radius: 50%;
          border: 2px solid #6c4ce4;
        }

        .header h1 {
          margin: 0 0 8px;
          color: #6c4ce4;
          font-size: 25px;
        }

        .header p {
          margin: 4px;
        }

        .receipt-number {
          text-align: right;
          font-weight: bold;
          margin-bottom: 20px;
        }

        table {
          width: 100%;
          border-collapse: collapse;
        }

        td {
          padding: 12px 8px;
          border-bottom: 1px solid #ddd;
        }

        td:last-child {
          text-align: right;
          font-weight: bold;
        }

        .amount {
          margin-top: 20px;
          padding: 18px;
          background: #f1edff;
          text-align: center;
          border-radius: 8px;
        }

        .amount h2 {
          color: #6c4ce4;
          margin: 5px 0;
        }

        .signature-section {
          margin-top: 45px;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 20px;
        }

        .signature-box {
          width: 48%;
          text-align: center;
        }

        .student-space {
          height: 75px;
        }

        .signature-line {
          border-top: 1px solid #555;
          padding-top: 8px;
          font-size: 13px;
        }

        .seal-image {
          width: 88px;
          height: 88px;
          object-fit: contain;
          display: block;
          margin: 0 auto 8px;
        }

        .trainer-signature {
          width: 145px;
          height: 65px;
          object-fit: contain;
          display: block;
          margin: 0 auto 5px;
        }

        .footer {
          margin-top: 35px;
          text-align: center;
          font-size: 13px;
          color: #555;
        }

        .print-button {
          display: block;
          margin: 20px auto;
          padding: 12px 25px;
          border: 0;
          border-radius: 6px;
          background: #6c4ce4;
          color: white;
          font-size: 15px;
          cursor: pointer;
        }

        @media print {
          * {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          body {
            background: white;
            padding: 0;
          }

          .receipt {
            margin: 0 auto;
            border: none;
          }

          .print-button {
            display: none;
          }
        }
      </style>
    </head>

    <body>
      <button class="print-button" onclick="window.print()">
        Print / Save as PDF
      </button>

      <div class="receipt">

        <div class="header">
          <img
            class="brand-logo"
            src="${escapeHTML(logoURL)}"
            alt="Maihar Physical Academy Logo"
          >

          <h1>Maihar Physical Academy</h1>
          <p>Student Fee Payment Receipt</p>
          <p>Dream • Prepare • Achieve</p>
        </div>

        <div class="receipt-number">
          Receipt No: ${escapeHTML(receiptNo)}
        </div>

        <table>
          <tr>
            <td>Student Name</td>
            <td>${escapeHTML(studentName)}</td>
          </tr>

          <tr>
            <td>Payment Date</td>
            <td>${escapeHTML(date)}</td>
          </tr>

          <tr>
            <td>Payment Mode</td>
            <td>${escapeHTML(mode)}</td>
          </tr>

          <tr>
            <td>Total Fees</td>
            <td>${money(totalFees)}</td>
          </tr>

          <tr>
            <td>Previously Paid</td>
            <td>${money(previousPaid)}</td>
          </tr>

          <tr>
            <td>Current Payment</td>
            <td>${money(amount)}</td>
          </tr>

          <tr>
            <td>Total Paid After Payment</td>
            <td>${money(newPaid)}</td>
          </tr>

          <tr>
            <td>Remaining Balance</td>
            <td>${money(remaining)}</td>
          </tr>
        </table>

        <div class="amount">
          <p>Amount Received</p>
          <h2>${money(amount)}</h2>
        </div>

        <div class="signature-section">

          <div class="signature-box">
            <div class="student-space"></div>

            <div class="signature-line">
              Student Signature
            </div>
          </div>

          <div class="signature-box">


            <img
              class="trainer-signature"
              src="${escapeHTML(signatureURL)}"
              alt="Trainer Signature"
            >

            <div class="signature-line">
              Authorized Signature
            </div>

          </div>

        </div>

        <div class="footer">
          <p>Thank you for your payment.</p>
          <p>Maihar Physical Academy</p>
          <p>This is a computer-generated receipt.</p>
        </div>

      </div>
    </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(receiptHTML);
  printWindow.document.close();
}


// NOTIFICATIONS

function noticeHTML(notice) {
  return `
    <article class="notice-card">
      <h4>${escapeHTML(notice.title)}</h4>
      <p>${escapeHTML(notice.body)}</p>
      <div class="notice-meta">
        Posted by ${escapeHTML(notice.by)} ·
        ${escapeHTML(notice.date)}
      </div>
    </article>
  `;
}

function renderNotices() {
  const notices = [...data.notices].reverse();

  $("allNotices").innerHTML =
    notices.map(noticeHTML).join("") || "<p>No notifications available.</p>";
}

// ADD NOTICE

$("addNoticeBtn").addEventListener("click", function () {
  if (isTrainer()) {
    $("noticeDialog").showModal();
  }
});

$("noticeForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  if (!isTrainer()) return;

  const form = new FormData(this);

  const title = String(form.get("title")).trim();
  const body = String(form.get("body")).trim();

  if (!title || !body) {
    alert("Please enter notice title and message.");
    return;
  }

  try {
    await apiRequest("/notices", "POST", { title, body });

    this.reset();
    $("noticeDialog").close();

    await loadBackendData();
    renderAll();

    showToast("Notice published successfully.");
  } catch (error) {
    alert(error.message || "Unable to publish notice.");
    console.error("Notice Error:", error);
  }
});

// CLOSE DIALOGS

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", function () {
    $(this.dataset.close).close();
  });
});

// REFRESH ALL SECTIONS

function renderAll() {
  if (!currentUser) return;

  renderDashboard();
  renderStudents();
  renderAttendance();
  renderFees();
  renderNotices();

  $("year").textContent = new Date().getFullYear();
}

// RESTORE LOGIN SESSION

async function restoreSession() {
  if (!authToken) return;

  try {
    const profile = await apiRequest("/me");

    currentUser = {
      id: profile.user.id,
      name: profile.user.full_name,
      username: profile.user.username,
      phone: profile.user.phone || "",
      role: profile.user.role,
      profilePicture: profile.user.profile_picture || "",
      totalFees: Number(profile.user.total_fees || 0),
      paidFees: Number(profile.user.paid_fees || 0),
    };

    await loadBackendData();

    $("loginPage").classList.add("hidden");
    $("app").classList.remove("hidden");

    closeMobileMenu();
    renderProfile();
    applyRoleVisibility();
    closeProfileActions();

    $("attendanceDate").value = today();

    showPage("dashboard");
    renderAll();
    startLiveSync();
  } catch (error) {
    console.error("Session Restore Error:", error);

    stopLiveSync();

    authToken = null;
    currentUser = null;

    localStorage.removeItem("maihar_auth_token");

    $("app").classList.add("hidden");
    $("loginPage").classList.remove("hidden");
  }
}

restoreSession();
