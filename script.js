// 1. Firebase Realtime Database & Cloud Messaging Configuration
// Fill in apiKey, projectId, messagingSenderId, appId, and FCM_VAPID_KEY from
// Firebase Console -> Project Settings -> General & Cloud Messaging (Web Push certificates)
const firebaseConfig = {
  apiKey: "AIzaSyA9hmxm_sdhDB2K4DL_00EhQ4Ucj36w6fQ",
  authDomain: "academic-calendar-tracker.firebaseapp.com",
  databaseURL:
    "https://academic-calendar-tracker-default-rtdb.asia-southeast1.firebasedatabase.app/",
  projectId: "academic-calendar-tracker",
  messagingSenderId: "96679993284",
  appId: "1:96679993284:web:db535cb91dee93265e0e91",
};
const FCM_VAPID_KEY = "BJndCqYzDVs3_8jv1wvLM4UK1pn-Dlti4YmhvXOKJkA_RIuSCq-y6jzuDiYkYkXoeXNwJK7w-LGF-JxZhWqnIoA";

let db = null;
let syncRef = null;
try {
  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }
  db = firebase.database();
} catch (e) {
  console.warn("Firebase fallback to local storage mode.", e);
}

// Host-configured Academic Calendar PDF (updated by admin at start of each trimester)
const ACADEMIC_CALENDAR_PDF_URL = "Academic Calendar 263.pdf";

// Master Dynamic Data Structures (populated from hosted Academic Calendar PDF)
let ALL_CLASSES = [];
let MIDTERM_DAYS = [];
let FINAL_DAYS = [];
let ACADEMIC_EVENTS = [];
let calendarMeta = {
  termName: "",
  trimesterCode: "",
  nextTrimesterText: "",
  startDateStr: "",
  endDateStr: "",
  sourceFileName: "",
};

let scheduleSettings = {
  startTime: "08:30",
  cutoffTime: "16:30",
};

let isParsingAcademicCalendar = false;

// App State
let completedClasses = new Set();
let completedEvents = new Set();
let completedExams = new Set();
let userEvaluations = [];
let makeupMeetingLinks = {};
let studentExamEntries = {};
let facultyExamDuties = {};
let facultyRoutineEntries = [];
let studentRoutineEntries = [];
let userRole = "";
let pendingRoleSelection = "";

let currentFilter = "ALL";
let currentCourseFilter = "ALL";
let currentEventFilter = "ALL";

// Assessment Filters
let currentEvalFilter = "ALL";
let currentEvalStatusFilter = "ALL";
let currentEvalUrgencyFilter = "ALL";

let currentPage = "calendar";
let syncCode = "";

const STORAGE_KEY = "calendar_263_completed_classes_v1";
const EVENTS_STORAGE_KEY = "calendar_263_completed_events_v1";
const EVALS_STORAGE_KEY = "calendar_263_user_evaluations_v1";
const EXAMS_STORAGE_KEY = "calendar_263_completed_exams_v1";
const LINKS_STORAGE_KEY = "calendar_263_makeup_links_v1";
const STUDENT_EXAMS_STORAGE_KEY = "calendar_263_student_exams_v1";
const FACULTY_DUTIES_STORAGE_KEY = "calendar_263_faculty_duties_v1";
const FACULTY_ROUTINE_STORAGE_KEY = "uiu_faculty_routine_v1";
const STUDENT_ROUTINE_STORAGE_KEY = "uiu_student_routine_v1";
const USER_ROLE_STORAGE_KEY = "uiu_user_role_v1";

function getActiveRoutineEntries() {
  return userRole === "student" ? studentRoutineEntries : facultyRoutineEntries;
}

function setActiveRoutineEntries(entries) {
  if (userRole === "student") {
    studentRoutineEntries = entries;
  } else {
    facultyRoutineEntries = entries;
  }
}
const DYNAMIC_CALENDAR_KEY = "uiu_dynamic_academic_calendar_v1";
const SCHEDULE_SETTINGS_KEY = "uiu_schedule_time_settings_v1";
const SYNC_CODE_KEY = "calendar_263_sync_code_v1";

function generateRaw8CharToken() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let part1 = "",
    part2 = "";
  for (let i = 0; i < 4; i++) {
    part1 += chars.charAt(Math.floor(Math.random() * chars.length));
    part2 += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${part1}-${part2}`;
}

async function initSyncCode() {
  let code = localStorage.getItem(SYNC_CODE_KEY);
  if (!code || code.length < 12) {
    code = `UIU-CAL-${generateRaw8CharToken()}`;
    localStorage.setItem(SYNC_CODE_KEY, code);
  }
  syncCode = code.toUpperCase();
  const displayEl = document.getElementById("sync-code-display");
  if (displayEl) displayEl.innerText = syncCode;
}

function loadState() {
  try {
    const savedCalendar = localStorage.getItem(DYNAMIC_CALENDAR_KEY);
    if (savedCalendar) {
      const parsed = JSON.parse(savedCalendar);
      ALL_CLASSES = Array.isArray(parsed.ALL_CLASSES) ? parsed.ALL_CLASSES : [];
      MIDTERM_DAYS = Array.isArray(parsed.MIDTERM_DAYS) ? parsed.MIDTERM_DAYS : [];
      FINAL_DAYS = Array.isArray(parsed.FINAL_DAYS) ? parsed.FINAL_DAYS : [];
      ACADEMIC_EVENTS = Array.isArray(parsed.ACADEMIC_EVENTS) ? parsed.ACADEMIC_EVENTS : [];
      calendarMeta = parsed.calendarMeta || calendarMeta;
    }

    const savedSettings = localStorage.getItem(SCHEDULE_SETTINGS_KEY);
    if (savedSettings) {
      const parsedSettings = JSON.parse(savedSettings);
      if (parsedSettings.startTime) scheduleSettings.startTime = parsedSettings.startTime;
      if (parsedSettings.cutoffTime) scheduleSettings.cutoffTime = parsedSettings.cutoffTime;
    }

    const savedClasses = localStorage.getItem(STORAGE_KEY);
    if (savedClasses) completedClasses = new Set(JSON.parse(savedClasses));

    const savedEvents = localStorage.getItem(EVENTS_STORAGE_KEY);
    if (savedEvents) completedEvents = new Set(JSON.parse(savedEvents));

    const savedEvals = localStorage.getItem(EVALS_STORAGE_KEY);
    if (savedEvals) userEvaluations = JSON.parse(savedEvals);

    const savedExams = localStorage.getItem(EXAMS_STORAGE_KEY);
    if (savedExams) completedExams = new Set(JSON.parse(savedExams));

    const savedLinks = localStorage.getItem(LINKS_STORAGE_KEY);
    if (savedLinks) makeupMeetingLinks = JSON.parse(savedLinks);

    const savedStudentExams = localStorage.getItem(STUDENT_EXAMS_STORAGE_KEY);
    if (savedStudentExams) studentExamEntries = JSON.parse(savedStudentExams);

    const savedFacultyDuties = localStorage.getItem(FACULTY_DUTIES_STORAGE_KEY);
    if (savedFacultyDuties) facultyExamDuties = JSON.parse(savedFacultyDuties);

    const savedFacultyRoutine = localStorage.getItem(FACULTY_ROUTINE_STORAGE_KEY);
    if (savedFacultyRoutine) facultyRoutineEntries = JSON.parse(savedFacultyRoutine);

    const savedStudentRoutine = localStorage.getItem(STUDENT_ROUTINE_STORAGE_KEY);
    if (savedStudentRoutine) studentRoutineEntries = JSON.parse(savedStudentRoutine);

    const savedRole = localStorage.getItem(USER_ROLE_STORAGE_KEY);
    if (savedRole === "student" || savedRole === "faculty") userRole = savedRole;
  } catch (e) {
    console.error("Failed loading state:", e);
  }
}

let isRemoteUpdating = false;

function saveState() {
  try {
    localStorage.setItem(
      DYNAMIC_CALENDAR_KEY,
      JSON.stringify({
        ALL_CLASSES,
        MIDTERM_DAYS,
        FINAL_DAYS,
        ACADEMIC_EVENTS,
        calendarMeta,
      }),
    );
    localStorage.setItem(
      SCHEDULE_SETTINGS_KEY,
      JSON.stringify(scheduleSettings),
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...completedClasses]));
    localStorage.setItem(
      EVENTS_STORAGE_KEY,
      JSON.stringify([...completedEvents]),
    );
    localStorage.setItem(EVALS_STORAGE_KEY, JSON.stringify(userEvaluations));
    localStorage.setItem(
      EXAMS_STORAGE_KEY,
      JSON.stringify([...completedExams]),
    );
    localStorage.setItem(LINKS_STORAGE_KEY, JSON.stringify(makeupMeetingLinks));
    localStorage.setItem(
      STUDENT_EXAMS_STORAGE_KEY,
      JSON.stringify(studentExamEntries),
    );
    localStorage.setItem(
      FACULTY_DUTIES_STORAGE_KEY,
      JSON.stringify(facultyExamDuties),
    );
    localStorage.setItem(
      FACULTY_ROUTINE_STORAGE_KEY,
      JSON.stringify(facultyRoutineEntries),
    );
    localStorage.setItem(
      STUDENT_ROUTINE_STORAGE_KEY,
      JSON.stringify(studentRoutineEntries),
    );
    localStorage.setItem(USER_ROLE_STORAGE_KEY, userRole);

    if (db && syncCode && !isRemoteUpdating) {
      db.ref("UIU_Calendar_263/sync_sessions/" + syncCode).set({
        calendarData: {
          ALL_CLASSES,
          MIDTERM_DAYS,
          FINAL_DAYS,
          ACADEMIC_EVENTS,
          calendarMeta,
        },
        scheduleSettings,
        completedClasses: [...completedClasses],
        completedEvents: [...completedEvents],
        completedExams: [...completedExams],
        userEvaluations,
        makeupMeetingLinks,
        studentExamEntries,
        facultyExamDuties,
        facultyRoutineEntries,
        studentRoutineEntries,
        userRole,
        lastUpdated: Date.now(),
      });
    }
  } catch (e) {
    console.error("Failed saving state:", e);
  }
}

function setupFirebaseSync() {
  if (!db || !syncCode) return;
  if (syncRef) syncRef.off();

  syncRef = db.ref("UIU_Calendar_263/sync_sessions/" + syncCode);
  syncRef.on("value", (snapshot) => {
    const data = snapshot.val();
    if (data) {
      isRemoteUpdating = true;
      if (data.calendarData) {
        ALL_CLASSES = data.calendarData.ALL_CLASSES || [];
        MIDTERM_DAYS = data.calendarData.MIDTERM_DAYS || [];
        FINAL_DAYS = data.calendarData.FINAL_DAYS || [];
        ACADEMIC_EVENTS = data.calendarData.ACADEMIC_EVENTS || [];
        calendarMeta = data.calendarData.calendarMeta || calendarMeta;
      }
      if (data.scheduleSettings) {
        scheduleSettings = {
          startTime: data.scheduleSettings.startTime || scheduleSettings.startTime,
          cutoffTime: data.scheduleSettings.cutoffTime || scheduleSettings.cutoffTime,
        };
      }
      completedClasses = new Set(data.completedClasses || []);
      completedEvents = new Set(data.completedEvents || []);
      completedExams = new Set(data.completedExams || []);
      userEvaluations = data.userEvaluations || [];
      makeupMeetingLinks = data.makeupMeetingLinks || {};
      studentExamEntries = data.studentExamEntries || {};
      facultyExamDuties = data.facultyExamDuties || {};
      facultyRoutineEntries = Array.isArray(data.facultyRoutineEntries)
        ? data.facultyRoutineEntries
        : [];
      studentRoutineEntries = Array.isArray(data.studentRoutineEntries)
        ? data.studentRoutineEntries
        : [];
      if (!hasSelectedRole() && (data.userRole === "student" || data.userRole === "faculty")) {
        userRole = data.userRole;
      }

      syncPastClassesAndEvents();
      updateHeaderAndBanners();
      syncRoleUi();
      renderCalendar();
      if (typeof renderRoutineReviewList === "function") {
        renderRoutineReviewList();
      }
      renderDashboard();
      renderEvaluations();
      applyDefaultExamSectionState();
      renderEvents();

      isRemoteUpdating = false;
    } else {
      saveState();
    }
  });
}

function formatTime12h(time24) {
  const [hStr, mStr] = (time24 || "16:30").split(":");
  let h = parseInt(hStr, 10);
  const m = mStr || "00";
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

function updateHeaderAndBanners() {
  const titleEl = document.getElementById("header-app-title");
  const subEl = document.getElementById("header-term-subtitle");
  const cutoffTextEl = document.getElementById("auto-sync-cutoff-text");
  const nextTermEl = document.getElementById("next-trimester-badge");
  const midTitleEl = document.getElementById("midterm-section-title");
  const midDaysEl = document.getElementById("midterm-section-days");
  const finTitleEl = document.getElementById("final-section-title");
  const finDaysEl = document.getElementById("final-section-days");
  const makeupTitleEl = document.getElementById("makeup-schedule-title");

  if (titleEl) {
    titleEl.textContent = calendarMeta.trimesterCode
      ? `UIU Calendar ${calendarMeta.trimesterCode}`
      : "UIU Academic Tracker";
  }
  if (subEl) {
    subEl.textContent = calendarMeta.termName
      ? `${calendarMeta.termName} academic term`
      : "Upload academic calendar PDF";
  }
  if (cutoffTextEl) {
    cutoffTextEl.textContent = `Dates that have passed (after ${formatTime12h(scheduleSettings.cutoffTime)}) are marked completed automatically.`;
  }
  if (nextTermEl) {
    nextTermEl.textContent = calendarMeta.nextTrimesterText || "Auto-synced";
  }

  const midEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "EXAM" && /mid/i.test(e.title),
  );
  const finEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "EXAM" && /final/i.test(e.title),
  );
  if (midTitleEl) {
    midTitleEl.textContent = midEvent
      ? `Mid-Term Examination Schedule (${midEvent.dateDisplay})`
      : "Mid-Term Examination Schedule";
  }
  if (midDaysEl) {
    midDaysEl.textContent = `${MIDTERM_DAYS.length} day${MIDTERM_DAYS.length === 1 ? "" : "s"}`;
  }
  const isMidDone = isExamWindowCompleted("midterm");
  const midBadgeEl = document.getElementById("midterm-completed-badge");
  if (midBadgeEl) midBadgeEl.classList.toggle("hidden", !isMidDone);
  syncExamUploadDisabledState("midterm", isMidDone);

  if (finTitleEl) {
    finTitleEl.textContent = finEvent
      ? `Final Examination Window Schedule (${finEvent.dateDisplay})`
      : "Final Examination Window Schedule";
  }
  if (finDaysEl) {
    finDaysEl.textContent = `${FINAL_DAYS.length} day${FINAL_DAYS.length === 1 ? "" : "s"}`;
  }
  const isFinDone = isExamWindowCompleted("final");
  const finBadgeEl = document.getElementById("final-completed-badge");
  if (finBadgeEl) finBadgeEl.classList.toggle("hidden", !isFinDone);
  syncExamUploadDisabledState("final", isFinDone);
  if (makeupTitleEl) {
    const makeupCount = ALL_CLASSES.filter((c) => c.isMakeup).length;
    makeupTitleEl.textContent =
      makeupCount > 0
        ? `Online makeup schedule (${makeupCount} class${makeupCount === 1 ? "" : "es"})`
        : "Online makeup schedule";
  }
}

function updateScheduleTimeSettings() {
  const startEl = document.getElementById("setting-start-time");
  const cutoffEl = document.getElementById("setting-cutoff-time");
  if (startEl && startEl.value) scheduleSettings.startTime = startEl.value;
  if (cutoffEl && cutoffEl.value) scheduleSettings.cutoffTime = cutoffEl.value;

  saveState();
  syncPastClassesAndEvents();
  updateHeaderAndBanners();
  renderCalendar();
  renderDashboard();
  renderEvaluations();
  renderEvents();
}

function openSyncModal() {
  const modal = document.getElementById("sync-modal");
  const displayEl = document.getElementById("sync-code-display");
  const startEl = document.getElementById("setting-start-time");
  const cutoffEl = document.getElementById("setting-cutoff-time");
  if (displayEl) displayEl.innerText = syncCode || "GENERATING...";
  if (startEl) startEl.value = scheduleSettings.startTime || "08:30";
  if (cutoffEl) cutoffEl.value = scheduleSettings.cutoffTime || "16:30";
  updatePushNotificationUi();
  if (modal) modal.classList.remove("hidden");
}

function closeSyncModal() {
  const modal = document.getElementById("sync-modal");
  if (modal) modal.classList.add("hidden");
}

function copySyncCode() {
  navigator.clipboard.writeText(syncCode);
  const msg = document.getElementById("sync-status-msg");
  if (msg) {
    msg.innerText = "Sync code copied to clipboard!";
    msg.classList.remove("hidden");
  }
}

function connectSyncCode(e) {
  e.preventDefault();
  const inputVal = document
    .getElementById("input-sync-code")
    .value.trim()
    .toUpperCase();
  if (!inputVal) return;

  syncCode = inputVal;
  localStorage.setItem(SYNC_CODE_KEY, syncCode);
  setupFirebaseSync();
  closeSyncModal();
}

function switchPage(page) {
  currentPage = page;
  ["calendar", "dashboard", "events", "assessments"].forEach((p) => {
    const el = document.getElementById(`page-${p}`);
    if (el) el.classList.add("hidden");
  });

  const activeEl = document.getElementById(`page-${page}`);
  if (activeEl) activeEl.classList.remove("hidden");

  syncDailySummaryVisibility();
  updateBackToTopVisibility();

  if (page === "calendar") {
    renderCalendar();
    scrollToCurrentDay();
  } else if (page === "dashboard") {
    renderDashboard();
    window.scrollTo({ top: 0, behavior: "auto" });
  } else if (page === "assessments") {
    renderEvaluations();
    applyDefaultExamSectionState();
    window.scrollTo({ top: 0, behavior: "auto" });
  } else if (page === "events") {
    renderEvents();
    scrollToFirstPendingEvent();
  }

  updateNavigation();
}

function updateNavigation() {
  const navCal = document.getElementById("nav-calendar");
  const navDash = document.getElementById("nav-dashboard");
  const navEvt = document.getElementById("nav-events");
  const navEval = document.getElementById("nav-assessments");

  const inactiveStyle =
    "relative z-[2] flex flex-col items-center justify-center h-full w-full text-xs font-medium text-[#737373]";
  const activeStyle =
    "relative z-[2] flex flex-col items-center justify-center h-full w-full text-xs font-bold text-brand-700";

  if (navCal)
    navCal.className = currentPage === "calendar" ? activeStyle : inactiveStyle;
  if (navDash)
    navDash.className =
      currentPage === "dashboard" ? activeStyle : inactiveStyle;
  if (navEval)
    navEval.className =
      currentPage === "assessments" ? activeStyle : inactiveStyle;
  if (navEvt)
    navEvt.className = currentPage === "events" ? activeStyle : inactiveStyle;

  positionNavPillIndicator();
}

function positionNavPillIndicator(immediate = false) {
  const pill = document.getElementById("nav-pill-indicator");
  const navMap = {
    calendar: "nav-calendar",
    dashboard: "nav-dashboard",
    assessments: "nav-assessments",
    events: "nav-events",
  };
  const activeBtn = document.getElementById(navMap[currentPage] || "nav-calendar");
  if (!pill || !activeBtn) return;

  if (!pill.style.opacity || pill.style.opacity === "0") {
    immediate = true;
  }

  if (immediate) {
    pill.style.transition = "none";
  }

  const centerX =
    activeBtn.offsetLeft + activeBtn.offsetWidth / 2 - pill.offsetWidth / 2;
  pill.style.transform = `translate3d(${centerX}px, 0, 0)`;
  pill.style.opacity = "1";

  if (immediate) {
    pill.offsetHeight; // force reflow before restoring transition
    pill.style.transition = "";
  }
}

window.addEventListener("resize", () => {
  positionNavPillIndicator(true);
  if (currentPage === "calendar") syncDailySummaryVisibility();
});

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateBackToTopVisibility() {
  const btn = document.getElementById("back-to-top-btn");
  if (!btn) return;
  const show = currentPage !== "calendar" && window.scrollY > 240;
  btn.classList.toggle("opacity-0", !show);
  btn.classList.toggle("pointer-events-none", !show);
  btn.classList.toggle("translate-y-2", !show);
}

window.addEventListener("scroll", updateBackToTopVisibility, { passive: true });

function setCourseFilter(courseCode) {
  currentCourseFilter = courseCode || "ALL";
  renderCourseFilterChips();
  renderCalendar();
}

function renderCourseFilterChips() {
  const bar = document.getElementById("course-filter-bar");
  const chipsEl = document.getElementById("course-filter-chips");
  if (!bar || !chipsEl) return;

  const entries = getActiveRoutineEntries() || [];
  const courses = Array.from(
    new Set(
      entries
        .map((e) => String(e.course || "").trim().toUpperCase())
        .filter(Boolean),
    ),
  ).sort();

  if (courses.length === 0) {
    currentCourseFilter = "ALL";
    bar.classList.add("hidden");
    chipsEl.innerHTML = "";
    return;
  }

  if (currentCourseFilter !== "ALL" && !courses.includes(currentCourseFilter)) {
    currentCourseFilter = "ALL";
  }

  bar.classList.remove("hidden");
  const allActive = currentCourseFilter === "ALL";
  const activeCls =
    "course-filter-btn px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors duration-150 bg-[#0284c7] text-white border-[#0284c7] cursor-pointer";
  const inactiveCls =
    "course-filter-btn px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors duration-150 bg-[#f4f4f5] text-[#525252] border-[#171717]/[0.08] hover:text-[#171717] hover:bg-[#e4e4e7] cursor-pointer";

  chipsEl.innerHTML = [
    `<button type="button" onclick="setCourseFilter('ALL')" class="${allActive ? activeCls : inactiveCls}">All courses</button>`,
    ...courses.map((course) => {
      const isAct = currentCourseFilter === course;
      const safeAttr = course.replace(/'/g, "\\'");
      return `<button type="button" onclick="setCourseFilter('${safeAttr}')" class="${isAct ? activeCls : inactiveCls}">${escapeRoutineHtml(course)}</button>`;
    }),
  ].join("");
}

function setFilter(filter) {
  currentFilter = filter;
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.className =
      "filter-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all bg-white text-slate-600 border-slate-200 hover:bg-slate-50";
  });
  const activeBtn = document.getElementById(`filter-${filter}`);
  if (activeBtn) {
    activeBtn.className =
      filter === "MAKEUP"
        ? "filter-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all bg-gradient-to-r from-amber-500 to-orange-500 text-white border-amber-500 shadow-md shadow-amber-500/20"
        : "filter-btn px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all bg-gradient-to-r from-brand-600 to-indigo-600 text-white border-brand-600 shadow-md shadow-brand-500/20";
  }
  renderCalendar();
}

// Check if Date and configured cutoff time have passed
function isDatePassed(dateStr) {
  if (!dateStr) return false;
  const now = new Date();
  const [y, m, d] = dateStr.split("-").map(Number);
  const [cutH, cutM] = (scheduleSettings.cutoffTime || "16:30")
    .split(":")
    .map(Number);
  const targetCutoff = new Date(y, m - 1, d, cutH, cutM, 0, 0);
  return now >= targetCutoff;
}

function isTodayDate(dateStr) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return dateStr === `${yyyy}-${mm}-${dd}`;
}

function isClassOngoing(dateStr) {
  if (!isTodayDate(dateStr) || isDatePassed(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const [startH, startM] = (scheduleSettings.startTime || "08:30")
    .split(":")
    .map(Number);
  const startCutoff = new Date(y, m - 1, d, startH, startM, 0, 0);
  return new Date() >= startCutoff;
}

function renderCalendarSkeleton(container) {
  container.innerHTML = [0, 1]
    .map(
      () => `
      <div class="rounded-2xl border border-[#171717]/[0.08] bg-[#ffffff] p-4 sm:p-5 space-y-4">
        <div class="flex items-center justify-between gap-3 bg-[#f4f4f5] p-3.5 rounded-xl">
          <div class="flex items-center gap-2.5">
            <div class="skeleton-block w-5 h-5"></div>
            <div class="skeleton-block w-32 h-5"></div>
            <div class="skeleton-block w-20 h-5 rounded-full"></div>
          </div>
          <div class="skeleton-block w-24 h-6 rounded-lg"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-3.5">
          ${Array.from({ length: 5 })
          .map(
            () => `
              <div class="p-3.5 rounded-xl border border-[#171717]/[0.08] bg-[#f4f4f5]/50 space-y-3">
                <div class="flex items-center justify-between">
                  <div class="skeleton-block w-16 h-4"></div>
                  <div class="skeleton-block w-10 h-4"></div>
                </div>
                <div class="space-y-1.5">
                  <div class="skeleton-block w-24 h-3.5"></div>
                  <div class="skeleton-block w-20 h-3"></div>
                </div>
                <div class="pt-2 border-t border-[#171717]/[0.06] flex items-center justify-between">
                  <div class="skeleton-block w-20 h-6"></div>
                  <div class="skeleton-block w-14 h-4"></div>
                </div>
              </div>`,
          )
          .join("")}
        </div>
      </div>`,
    )
    .join("");
}

function renderCalendar() {
  const container = document.getElementById("calendar-container");
  if (!container) return;
  container.innerHTML = "";

  if (isParsingAcademicCalendar) {
    renderCalendarSkeleton(container);
    return;
  }

  if (ALL_CLASSES.length === 0 && ACADEMIC_EVENTS.length === 0) {
    const isFileProtocol = window.location.protocol === "file:";
    container.innerHTML = `
      <div class="glass-card p-8 sm:p-10 rounded-2xl text-center space-y-4">
        <div class="w-12 h-12 rounded-2xl bg-[#f0f9ff] text-[#0284c7] border border-[#0284c7]/20 flex items-center justify-center mx-auto">
          <i data-lucide="calendar-clock" class="w-6 h-6"></i>
        </div>
        <div class="space-y-1.5 max-w-md mx-auto">
          <h2 class="text-sm sm:text-base font-semibold text-[#171717]">
            ${isFileProtocol ? "Local File Mode Detected" : "Academic Calendar Unavailable"}
          </h2>
          <p class="text-xs text-[#525252] leading-relaxed">
            ${isFileProtocol
        ? `Browsers block automatic <span class="font-mono text-[#171717]">fetch()</span> when opening <span class="font-mono text-[#171717]">index.html</span> directly via <span class="font-mono">file://</span>. Serve via Live Server / HTTP, or select <span class="font-mono text-[#171717]">${ACADEMIC_CALENDAR_PDF_URL}</span> once below:`
        : `Could not load <span class="font-mono text-[#171717]">${ACADEMIC_CALENDAR_PDF_URL}</span>. Ensure the hosted PDF is accessible.`
      }
          </p>
        </div>
        ${isFileProtocol
        ? `<div>
                <label class="cursor-pointer inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0284c7] hover:bg-[#0369a1] rounded-xl transition-colors duration-150">
                  <i data-lucide="file-up" class="w-4 h-4"></i>
                  <span>Load ${ACADEMIC_CALENDAR_PDF_URL}</span>
                  <input type="file" accept=".pdf,application/pdf" class="hidden" onchange="handleHostCalendarPdfUpload(this)" />
                </label>
              </div>`
        : ""
      }
      </div>`;
    const qComp = document.getElementById("quick-completed-count");
    const qRem = document.getElementById("quick-remaining-count");
    if (qComp) qComp.innerText = "0";
    if (qRem) qRem.innerText = "0";
    lucide.createIcons();
    return;
  }

  // Derive sorted unique YYYY-MM month keys dynamically from classes & exam dates
  const monthKeySet = new Set();
  ALL_CLASSES.forEach((c) => {
    if (c.dateStr) monthKeySet.add(c.dateStr.slice(0, 7));
  });
  [MIDTERM_DAYS[0], FINAL_DAYS[0]].forEach((d) => {
    if (d && d.dateStr) monthKeySet.add(d.dateStr.slice(0, 7));
  });

  const months = Array.from(monthKeySet).sort();
  const monthTitles = {};
  const monthDates = {};
  months.forEach((key) => {
    const [y, mo] = key.split("-").map(Number);
    monthDates[key] = { year: y, monthIndex: mo - 1 };
    monthTitles[key] = new Date(y, mo - 1, 1).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  });

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthIdx = now.getMonth();

  let activeFilterTotal = 0;
  let activeFilterCompleted = 0;

  // Track if we have flagged the first pending/upcoming class globally across the calendar grid
  let foundFirstPendingInCalendar = false;

  const formatDateFromStr = (dateStr, includeYear = true) => {
    if (!dateStr) return "";
    const [y, mo, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, mo - 1, d);
    return dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(includeYear ? { year: "numeric" } : {}),
    });
  };

  const parseEventRangeEndStr = (evt, fallbackDays) => {
    if (evt && evt.dateDisplay && evt.dateDisplay.includes("–")) {
      const endPart = evt.dateDisplay.split("–")[1].trim();
      const parsedEnd = new Date(endPart);
      if (!isNaN(parsedEnd)) {
        const y = parsedEnd.getFullYear();
        const mo = String(parsedEnd.getMonth() + 1).padStart(2, "0");
        const da = String(parsedEnd.getDate()).padStart(2, "0");
        return `${y}-${mo}-${da}`;
      }
    }
    if (fallbackDays && fallbackDays.length > 0) {
      return fallbackDays[fallbackDays.length - 1].dateStr;
    }
    return evt ? evt.dateStr : null;
  };

  const getMonthKeyForDateStr = (dateStr) => {
    if (!dateStr) return null;
    const key = dateStr.slice(0, 7);
    return months.includes(key) ? key : null;
  };

  const startEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "ACADEMIC" && /classes\s*begin/i.test(e.title),
  );
  const firstClass = ALL_CLASSES[0];
  const startDateStr = startEvent
    ? startEvent.dateStr
    : firstClass
      ? firstClass.dateStr
      : null;
  const startDateDisplay = startEvent
    ? startEvent.dateDisplay
    : formatDateFromStr(startDateStr);

  const midExamEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "EXAM" && /mid/i.test(e.title),
  );
  const finalExamEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "EXAM" && /final/i.test(e.title),
  );

  const examPeriodsByMonth = {};
  if (midExamEvent || MIDTERM_DAYS.length > 0) {
    const midStart = midExamEvent
      ? midExamEvent.dateStr
      : MIDTERM_DAYS[0].dateStr;
    const midEnd = parseEventRangeEndStr(midExamEvent, MIDTERM_DAYS);
    const midMonthKey = getMonthKeyForDateStr(midStart);
    if (midMonthKey) {
      examPeriodsByMonth[midMonthKey] = {
        id: "midterm-calendar-tile",
        dateLabel: `${formatDateFromStr(midStart, false).toUpperCase()} – ${formatDateFromStr(midEnd, false).toUpperCase()}`,
        title: midExamEvent ? midExamEvent.title.replace(/inations$/i, "") : "Mid-Term Exam",
        subtitle: `${MIDTERM_DAYS.length} exam days · ${formatDateFromStr(midStart).split(", ")[1] || ""}`,
        startDateStr: midStart,
        endDateStr: midEnd,
        sectionId: "midterm-section",
        isMidterm: true,
      };
    }
  }
  if (finalExamEvent || FINAL_DAYS.length > 0) {
    const finStart = finalExamEvent
      ? finalExamEvent.dateStr
      : FINAL_DAYS[0].dateStr;
    const finEnd = parseEventRangeEndStr(finalExamEvent, FINAL_DAYS);
    const finMonthKey = getMonthKeyForDateStr(finStart);
    if (finMonthKey) {
      examPeriodsByMonth[finMonthKey] = {
        id: "final-calendar-tile",
        dateLabel: `${formatDateFromStr(finStart, false).toUpperCase()} – ${formatDateFromStr(finEnd, false).toUpperCase()}`,
        title: finalExamEvent ? finalExamEvent.title.replace(/inations$/i, "") : "Final Exam",
        subtitle: `${FINAL_DAYS.length} exam days · ${formatDateFromStr(finEnd).split(", ")[1] || ""}`,
        startDateStr: finStart,
        endDateStr: finEnd,
        sectionId: "final-section",
        isMidterm: false,
      };
    }
  }

  const lastClass = ALL_CLASSES[ALL_CLASSES.length - 1];
  const trimesterEndDateStr = finalExamEvent
    ? parseEventRangeEndStr(finalExamEvent, FINAL_DAYS)
    : FINAL_DAYS.length > 0
      ? FINAL_DAYS[FINAL_DAYS.length - 1].dateStr
      : lastClass
        ? lastClass.dateStr
        : null;
  const trimesterEndShort = formatDateFromStr(trimesterEndDateStr, false);

  const activeCourseTracks = new Set();
  if (currentCourseFilter !== "ALL") {
    (getActiveRoutineEntries() || []).forEach((entry) => {
      if (String(entry.course || "").trim().toUpperCase() === currentCourseFilter) {
        if (entry.day1) activeCourseTracks.add(entry.day1);
        if (entry.day2) activeCourseTracks.add(entry.day2);
      }
    });
  }

  const getFilteredClassesForMonth = (monthKey) =>
    ALL_CLASSES.filter((c) => c.dateStr && c.dateStr.slice(0, 7) === monthKey).filter((c) => {
      const matchesCourse =
        currentCourseFilter === "ALL" || activeCourseTracks.has(c.track);
      if (!matchesCourse) return false;
      if (currentFilter === "ALL") return true;
      if (currentFilter === "MAKEUP") return c.isMakeup;
      if (currentFilter === "SAT-TUE")
        return c.track === "SAT" || c.track === "TUE";
      if (currentFilter === "SUN-WED")
        return c.track === "SUN" || c.track === "WED";
      return c.track === currentFilter;
    });

  const visibleMonths = months.filter(
    (m) =>
      getFilteredClassesForMonth(m).length > 0 ||
      (currentFilter === "ALL" && currentCourseFilter === "ALL"),
  );
  const firstVisibleMonth = visibleMonths[0];
  const lastVisibleMonth = visibleMonths[visibleMonths.length - 1];

  months.forEach((m) => {
    const filteredClasses = getFilteredClassesForMonth(m);

    if (
      filteredClasses.length === 0 &&
      (currentFilter !== "ALL" || currentCourseFilter !== "ALL")
    )
      return;

    const monthTotalCount = filteredClasses.length;
    const monthCompletedCount = filteredClasses.filter((c) =>
      completedClasses.has(c.id),
    ).length;
    const monthUpcomingCount = monthTotalCount - monthCompletedCount;

    activeFilterTotal += monthTotalCount;
    activeFilterCompleted += monthCompletedCount;

    // Check month status: Is Current Month vs Past Month
    const targetMonthObj = monthDates[m];
    const isCurrentMonth =
      currentYear === targetMonthObj.year &&
      currentMonthIdx === targetMonthObj.monthIndex;

    // Month is ended if target year/month is earlier than current year/month
    const isMonthEnded =
      targetMonthObj.year < currentYear ||
      (targetMonthObj.year === currentYear &&
        targetMonthObj.monthIndex < currentMonthIdx);

    const endedMonthBadgeHtml = isMonthEnded
      ? `<span class="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-slate-950 px-2 py-0.5 rounded-full shadow-sm whitespace-nowrap shrink-0">Completed</span>`
      : ``;

    const monthSection = document.createElement("div");
    monthSection.id = `month-card-${m}`;
    monthSection.className = `rounded-3xl border-2 shadow-sm p-3.5 sm:p-5 space-y-4`;

    // Header Badges
    const currentMonthBadgeHtml = isCurrentMonth
      ? `<span class="text-[10px] font-black uppercase tracking-wider bg-blue-300 text-slate-950 px-2 py-0.5 rounded-full shadow-sm whitespace-nowrap shrink-0">Current Month</span>`
      : ``;

    monthSection.innerHTML = `
      <button onclick="toggleSection('month-sec-${m}')" class="w-full flex flex-wrap items-center justify-between gap-2.5 p-3 sm:p-3.5 rounded-2xl shadow-sm cursor-pointer hover:opacity-95 transition-opacity text-left">
        <div class="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <i data-lucide="calendar" class="w-4 h-4 sm:w-5 sm:h-5 opacity-90 shrink-0"></i>
          <h2 class="text-sm sm:text-base font-extrabold tracking-wide whitespace-nowrap">${monthTitles[m]}</h2>
          ${currentMonthBadgeHtml}
          ${endedMonthBadgeHtml}
          <span class="text-[10px] sm:text-[11px] font-bold bg-white/20 backdrop-blur-md text-white px-2 sm:px-2.5 py-0.5 rounded-full border border-white/30 whitespace-nowrap shrink-0">${monthUpcomingCount} Upcoming</span>
        </div>
        <div class="flex items-center gap-2 sm:gap-3 shrink-0 ml-auto">
          <span class="text-[11px] sm:text-xs font-bold bg-white/20 backdrop-blur-md text-white px-2.5 sm:px-3 py-1 rounded-xl border border-white/30 whitespace-nowrap">${monthCompletedCount} / ${monthTotalCount} Done</span>
          <i id="month-sec-${m}-arrow" data-lucide="chevron-down" class="w-4 h-4 sm:w-5 sm:h-5 transform transition-transform shrink-0 ${isMonthEnded ? "" : "rotate-180"}"></i>
        </div>
      </button>
      <div id="month-sec-${m}" class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-3.5 transition-all ${isMonthEnded ? "hidden" : ""}"></div>
    `;

    container.appendChild(monthSection);
    const grid = document.getElementById(`month-sec-${m}`);

    const monthExam = currentFilter !== "MAKEUP" ? examPeriodsByMonth[m] : null;
    let monthExamInserted = false;

    if (m === firstVisibleMonth && startDateStr) {
      const startBanner = document.createElement("div");
      startBanner.className =
        "calendar-milestone-start col-span-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs";
      startBanner.innerHTML = `
        <div class="flex items-center gap-2.5">
          <span class="text-base leading-none" aria-hidden="true">🚀</span>
          <span class="text-[#525252]">
            <strong class="text-[#171717] font-semibold">${startEvent ? startEvent.title : "Trimester Classes Begin"}</strong>
            <span class="text-[#737373] mx-1.5">·</span>
            <span>${startEvent && startEvent.note ? startEvent.note : "Classes start"} (${startDateDisplay})</span>
          </span>
        </div>
        <span class="font-mono text-[11px] font-medium text-[#0284c7] bg-[#ffffff] px-2.5 py-0.5 rounded-md border border-[#0284c7]/25">${formatDateFromStr(startDateStr, false)}</span>
      `;
      grid.appendChild(startBanner);
    }

    filteredClasses.forEach((item) => {
      if (monthExam && !monthExamInserted && item.dateStr > monthExam.startDateStr) {
        grid.appendChild(createExamCalendarTile(monthExam));
        monthExamInserted = true;

        if (monthExam.isMidterm) {
          const postMidDivider = document.createElement("div");
          postMidDivider.className =
            "calendar-milestone-divider col-span-full flex items-center gap-3 py-1.5 my-0.5";
          postMidDivider.innerHTML = `
            <div class="h-px flex-1 bg-[#171717]/[0.12]"></div>
            <span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#525252] bg-[#ffffff] border border-[#171717]/[0.12] px-3 py-1 rounded-full shrink-0">
              <span class="w-1.5 h-1.5 rounded-full bg-[#0284c7]"></span>
              Post-Midterm Classes Resume · ${formatDateFromStr(item.dateStr)}
            </span>
            <div class="h-px flex-1 bg-[#171717]/[0.12]"></div>
          `;
          grid.appendChild(postMidDivider);
        }
      }
      const isDone = completedClasses.has(item.id);
      const isPast = isDatePassed(item.dateStr);
      const isOngoing = !isDone && !isPast && isClassOngoing(item.dateStr);
      const dayEvals = userEvaluations.filter((e) => e.dateId === item.id);
      const linkData = makeupMeetingLinks[item.id];

      // Check if this card is the very first upcoming/pending class (after today's ongoing class)
      let isFirstPendingItem = false;
      if (!isDone && !isPast && !isOngoing && !foundFirstPendingInCalendar) {
        isFirstPendingItem = true;
        foundFirstPendingInCalendar = true;
      }

      const card = document.createElement("div");
      if (isTodayDate(item.dateStr)) {
        card.dataset.today = "true";
      }
      if (isOngoing) {
        card.id = "ongoing-calendar-tile";
      } else if (isFirstPendingItem) {
        card.id = "first-pending-calendar-tile";
      }

      // Accent border for ongoing / first pending item
      let borderStyle = isDone
        ? "border-emerald-500 bg-emerald-50/80 shadow-sm"
        : isOngoing
          ? "border-violet-400 bg-violet-50/60 shadow-sm border-l-4 border-l-violet-600"
          : isFirstPendingItem
            ? "border-blue-400 bg-gradient-to-br from-blue-50/90 via-white to-blue-50/40 shadow-sm border-l-4 border-l-blue-500"
            : item.isMakeup
              ? "border-amber-300 bg-amber-50/60 hover:bg-amber-100/70"
              : "border-slate-200 bg-white hover:border-brand-300 hover:shadow-sm";

      card.className = `relative flex flex-col justify-between p-3 sm:p-3.5 rounded-xl border transition-colors select-none min-w-0 ${borderStyle}`;

      let trackBadgeClass = "bg-slate-100 text-slate-700";
      if (item.track === "SAT")
        trackBadgeClass = "bg-indigo-100 text-indigo-800";
      if (item.track === "SUN") trackBadgeClass = "bg-blue-100 text-blue-800";
      if (item.track === "TUE")
        trackBadgeClass = "bg-emerald-100 text-emerald-800";
      if (item.track === "WED")
        trackBadgeClass = "bg-purple-100 text-purple-800";

      let evalsHtml = "";
      if (dayEvals.length > 0) {
        evalsHtml = `<div class="mt-2 space-y-1">`;
        dayEvals.forEach((ev) => {
          let evBadge = "bg-rose-100 text-rose-800 border-rose-200";
          if (ev.type === "Presentation")
            evBadge = "bg-indigo-100 text-indigo-800 border-indigo-200";
          if (ev.type === "Assignment Deadline")
            evBadge = "bg-cyan-100 text-cyan-800 border-cyan-200";
          if (ev.type === "Update")
            evBadge = "bg-amber-100 text-amber-800 border-amber-200";

          const isLocked = isPast || isDone;
          const chipLabel = ev.title || ev.code;
          evalsHtml += isLocked
            ? `
            <div class="p-1.5 rounded-lg border text-[10px] ${evBadge} font-semibold flex items-center justify-between gap-1 opacity-85">
              <div class="truncate">
                <span class="font-extrabold mr-0.5">${chipLabel}:</span>
                <span>${ev.desc}</span>
              </div>
              <i data-lucide="lock" class="w-3 h-3 text-slate-400 shrink-0"></i>
            </div>
          `
            : `
            <div onclick="openEditEvalModal('${ev.id}', event)" class="p-1.5 rounded-lg border text-[10px] ${evBadge} font-semibold flex items-center justify-between gap-1 cursor-pointer hover:ring-2 hover:ring-brand-500/30">
              <div class="truncate">
                <span class="font-extrabold mr-0.5">${chipLabel}:</span>
                <span>${ev.desc}</span>
              </div>
              <i data-lucide="edit-2" class="w-3 h-3 text-slate-500 shrink-0"></i>
            </div>
          `;
        });
        evalsHtml += `</div>`;
      }

      let meetingLinkHtml = "";
      if (item.isMakeup) {
        if (linkData && linkData.url) {
          const aliasText = linkData.alias || "Join Meeting";
          meetingLinkHtml =
            isPast || isDone
              ? `
            <div class="mt-2">
              <button type="button" disabled class="inline-flex items-center gap-1 w-full justify-center text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 cursor-not-allowed opacity-75 truncate">
                <i data-lucide="video-off" class="w-3 h-3 shrink-0"></i>
                <span class="truncate">${aliasText}</span>
              </button>
            </div>
          `
              : `
            <div class="mt-2">
              <a href="${linkData.url}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 w-full justify-center text-[10px] font-bold text-amber-800 bg-amber-200 hover:bg-amber-300 px-2 py-0.5 rounded border border-amber-300 transition-colors truncate">
                <i data-lucide="video" class="w-3 h-3 text-amber-700 shrink-0"></i>
                <span class="truncate">${aliasText}</span>
              </a>
            </div>
          `;
        } else if (!isPast && !isDone) {
          meetingLinkHtml = `
            <div class="mt-2">
              <button onclick="openMeetingModal('${item.id}', '${item.month} ${item.dayNum}', event)" class="inline-flex items-center gap-1 w-full justify-center text-[10px] font-bold text-amber-700 bg-amber-100 hover:bg-amber-200 px-2 py-0.5 rounded border border-amber-300 transition-colors">
                <i data-lucide="link" class="w-3 h-3"></i> + Add Link
              </button>
            </div>
          `;
        }
      }

      const matchingRoutines = (getActiveRoutineEntries() || [])
        .filter((entry) => {
          const matchesTrack =
            entry.day1 === item.track || entry.day2 === item.track;
          if (!matchesTrack) return false;
          if (currentCourseFilter === "ALL") return true;
          return (
            String(entry.course || "").trim().toUpperCase() ===
            currentCourseFilter
          );
        })
        .sort(
          (a, b) =>
            parseRoutineStartMinutes(a.time) - parseRoutineStartMinutes(b.time),
        );

      let routineHtml = "";
      if (matchingRoutines.length > 0) {
        const routineSecId = `tile-routine-${item.id}`;
        const itemsHtml = matchingRoutines
          .map(
            (entry) => `
              <div class="text-[10px] font-medium text-slate-700 bg-white border border-slate-200/80 rounded px-1.5 py-1 leading-snug break-words">
                ${escapeRoutineHtml(formatRoutineEntryText(entry))}
              </div>`,
          )
          .join("");
        routineHtml = `
          <div class="mt-2">
            <button type="button" onclick="event.stopPropagation(); toggleSection('${routineSecId}')" class="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md border ${isDone ? "bg-emerald-50/70 border-emerald-200 text-emerald-800 hover:bg-emerald-100/70" : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"} text-[10px] font-semibold transition-colors">
              <span class="inline-flex items-center gap-1">
                <i data-lucide="calendar-clock" class="w-3 h-3 shrink-0"></i>
                Classes (${matchingRoutines.length})
              </span>
              <i id="${routineSecId}-arrow" data-lucide="chevron-down" class="w-3 h-3 transition-transform shrink-0"></i>
            </button>
            <div id="${routineSecId}" class="hidden mt-1.5 space-y-1">
              ${itemsHtml}
            </div>
          </div>
        `;
      }

      card.innerHTML = `
        <div>
          <div class="flex items-center justify-between gap-1.5 mb-2 flex-wrap">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="text-xs font-semibold ${isDone ? "text-emerald-900" : isOngoing ? "text-violet-950 font-semibold" : isFirstPendingItem ? "text-amber-950 font-semibold" : "text-slate-900"}">${item.month} ${item.dayNum}</span>
              ${isOngoing ? `<span class="ongoing-badge px-1.5 py-0.5 rounded text-[10px] font-medium text-white">Ongoing</span>` : isFirstPendingItem ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500 text-white">Next up</span>` : ``}
            </div>
            <span class="text-[10px] font-medium px-2 py-0.5 rounded-md ${trackBadgeClass} shrink-0">${item.dayName}</span>
          </div>

          <div class="space-y-1">
            <span class="text-xs ${isDone ? "text-emerald-700" : "text-slate-500"} font-medium block">
              Track: <strong class="${isDone ? "text-emerald-900" : "text-slate-800"}">${item.track}</strong> 
              <span class="text-[11px] font-bold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded border border-brand-200/60 ml-0.5">#${item.classNo}/12</span>
            </span>                  

            ${item.isMakeup
          ? `<div class="flex items-center justify-between pt-0.5">
                    <span class="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-200">
                      <i data-lucide="video" class="w-3 h-3"></i> Online Makeup
                    </span>
                   </div>`
          : `<span class="text-[10px] ${isDone ? "text-emerald-600" : "text-slate-400"}">Regular Class</span>`
        }
          </div>

          ${meetingLinkHtml}
          ${routineHtml}
          ${evalsHtml}
        </div>

        <div class="mt-3 pt-2 border-t ${isDone ? "border-emerald-200" : "border-slate-100"} flex items-center justify-between gap-2 flex-wrap">
          ${isPast || isDone
          ? `<button disabled class="text-[10px] font-bold text-slate-400 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded cursor-not-allowed flex items-center gap-0.5">
                  <i data-lucide="lock" class="w-3 h-3"></i> Locked
                 </button>`
          : `<button onclick="openEvalModal('${item.id}', '${item.month} ${item.dayNum}, ${item.dateStr.slice(0, 4)}', event)" class="text-[10px] font-bold text-brand-600 hover:text-brand-800 bg-brand-50 hover:bg-brand-100 px-2.5 py-1 rounded transition-colors flex items-center gap-0.5">
                  <i data-lucide="plus" class="w-3 h-3"></i> Assessment
                 </button>`
        }
          ${isPast || isDone
          ? `<span class="text-[10px] font-extrabold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-200">Completed</span>`
          : isOngoing
            ? `<span class="ongoing-status-pill text-[10px] font-semibold px-2 py-0.5 rounded-md">Ongoing</span>`
            : isFirstPendingItem
              ? `<span class="nextup-status-pill text-[10px] font-semibold px-2 py-0.5 rounded-md">Next Up</span>`
              : `<span class="text-[10px] font-semibold text-slate-400">Scheduled</span>`
        }
        </div>
      `;
      grid.appendChild(card);
    });

    if (monthExam && !monthExamInserted) {
      grid.appendChild(createExamCalendarTile(monthExam));
    }

    if (m === lastVisibleMonth && trimesterEndDateStr) {
      const isTrimesterDone = isDatePassed(trimesterEndDateStr);
      const endBanner = document.createElement("div");
      endBanner.className =
        "calendar-milestone-end col-span-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs";
      endBanner.innerHTML = `
        <div class="flex items-center gap-3">
          <span class="text-xl leading-none shrink-0" aria-hidden="true">🎓</span>
          <div>
            <p class="font-semibold text-[#171717] text-xs sm:text-sm">
              Well Done! Another trimester successfully completed. Now relax! ✨
            </p>
            <p class="text-[11px] text-[#525252] mt-0.5">
              You've made it past every class, assessment, and exam${finalExamEvent ? ` (${finalExamEvent.dateDisplay})` : ""}—take a breather and enjoy your break.
            </p>
          </div>
        </div>
        <span class="font-mono text-[11px] font-medium ${isTrimesterDone ? "text-[#15803d] bg-[#dcfce7] border-[#16a34a]/30" : "text-[#16a34a] bg-[#ffffff] border-[#16a34a]/25"} px-2.5 py-1 rounded-md border shrink-0">
          ${isTrimesterDone ? `Completed · ${trimesterEndShort}` : `Ends ${trimesterEndShort}`}
        </span>
      `;
      grid.appendChild(endBanner);
    }
  });

  const qComp = document.getElementById("quick-completed-count");
  const qRem = document.getElementById("quick-remaining-count");
  if (qComp) qComp.innerText = activeFilterCompleted;
  if (qRem) qRem.innerText = activeFilterTotal - activeFilterCompleted;

  attachInlineBackToTopButtons();

  lucide.createIcons();
}

function attachInlineBackToTopButtons() {
  const container = document.getElementById("calendar-container");
  if (!container) return;

  // Remove any previously inserted hovering buttons
  container
    .querySelectorAll(".inline-back-to-top-wrap, .inline-back-to-top-btn")
    .forEach((el) => el.remove());

  const ongoingTargets = container.querySelectorAll(
    '[data-today="true"], #ongoing-calendar-tile, [data-exam-ongoing="true"]',
  );
  const targetTile =
    ongoingTargets.length > 0
      ? ongoingTargets[ongoingTargets.length - 1]
      : document.getElementById("first-pending-calendar-tile");

  if (!targetTile || !targetTile.parentNode) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("aria-label", "Navigate to Top");
  btn.onclick = (event) => {
    event.stopPropagation();
    scrollToTop();
  };
  btn.className =
    "inline-back-to-top-btn col-span-full justify-self-center inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#171717] text-white hover:bg-[#2a2a2d] border border-[#38bdf8]/40 shadow-[0_6px_18px_rgba(0,0,0,0.22)] text-xs font-medium transition-all duration-150 cursor-pointer my-1";
  btn.innerHTML = `
    <i data-lucide="arrow-up" class="w-3.5 h-3.5 text-[#38bdf8]"></i>
    <span>Navigate to Top</span>
  `;
  targetTile.parentNode.insertBefore(btn, targetTile.nextSibling);
}

function createExamCalendarTile(exam) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDate = new Date(exam.startDateStr);
  startDate.setHours(0, 0, 0, 0);
  const daysUntil = Math.ceil((startDate - today) / (1000 * 60 * 60 * 24));
  const isExamDone = isBdtCutoffPassed(exam.endDateStr);
  const isExamOngoing = !isExamDone && daysUntil <= 0;

  const statusText = isExamDone
    ? "Completed"
    : isExamOngoing
      ? "Ongoing"
      : daysUntil === 1
        ? "Tomorrow"
        : `In ${daysUntil}d`;

  const card = document.createElement("div");
  card.id = exam.id;
  if (isExamOngoing) {
    card.dataset.examOngoing = "true";
  }
  card.className =
    "exam-calendar-tile relative flex flex-col justify-between p-3 sm:p-3.5 rounded-xl border transition-colors select-none min-w-0";

  const statusBadgeHtml = isExamDone
    ? `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#dcfce7] text-[#15803d] border border-[#16a34a]/25">Completed</span>`
    : isExamOngoing
      ? `<span class="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#ffe4e6] text-[#be123c] border border-[#e11d48]/30"><span class="w-1.5 h-1.5 rounded-full bg-[#e11d48] animate-pulse"></span>Ongoing</span>`
      : `<span class="text-[10px] font-semibold text-[#be123c] tabular-nums">${statusText}</span>`;

  card.innerHTML = `
    <div>
      <div class="flex items-center justify-between gap-1.5 mb-2 flex-wrap">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="text-xs font-semibold text-[#9f1239]">${exam.dateLabel}</span>
          ${isExamOngoing ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e11d48] text-white"><span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>Live</span>` : ""}
        </div>
        <span class="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#ffe4e6] text-[#be123c] border border-[#e11d48]/20 shrink-0">EXAM</span>
      </div>

      <div class="space-y-1">
        <span class="text-xs font-semibold text-[#171717] block">${exam.title}</span>
        <span class="text-[10px] text-[#737373] block">${exam.subtitle}</span>
      </div>
    </div>

    <div class="mt-3 pt-2 border-t border-[#e11d48]/15 flex items-center justify-between gap-2 flex-wrap">
      ${isExamDone
        ? `<button
            type="button"
            disabled
            aria-disabled="true"
            class="text-[10px] font-semibold text-slate-400 bg-slate-100 border border-slate-200 px-3 py-1 rounded flex items-center gap-1 cursor-not-allowed"
          >
            <i data-lucide="lock" class="w-3 h-3"></i>
            <span>Plan</span>
          </button>`
        : `<button
            type="button"
            onclick="navigateToExamSection('${exam.sectionId}')"
            class="text-[10px] font-semibold text-white bg-[#e11d48] hover:bg-[#be123c] px-3 py-1 rounded transition-colors flex items-center gap-1 cursor-pointer"
          >
            <i data-lucide="calendar-check" class="w-3 h-3"></i>
            <span>Plan</span>
          </button>`}
      ${statusBadgeHtml}
    </div>
  `;
  return card;
}

function scrollToCurrentDay() {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthStr = String(now.getMonth() + 1).padStart(2, "0");
  const currentMonthKey = `${currentYear}-${currentMonthStr}`;

  // Prefer today's class tile, then an ongoing exam tile, then the next upcoming class tile, then the current month card
  const targetEl =
    document.querySelector('#calendar-container [data-today="true"]') ||
    document.getElementById("ongoing-calendar-tile") ||
    document.querySelector('#calendar-container [data-exam-ongoing="true"]') ||
    document.getElementById("first-pending-calendar-tile") ||
    document.getElementById(`month-card-${currentMonthKey}`);

  if (targetEl) {
    setTimeout(() => {
      const headerEl = document.querySelector("header");
      const summaryEl = document.getElementById("daily-summary-toast");
      const summaryOffset =
        summaryEl && !summaryEl.classList.contains("hidden")
          ? summaryEl.getBoundingClientRect().height + 12
          : 0;
      const headerOffset =
        (headerEl ? headerEl.getBoundingClientRect().height : 80) +
        summaryOffset +
        16;
      const elementPosition = targetEl.getBoundingClientRect().top;
      const offsetPosition =
        elementPosition + window.pageYOffset - headerOffset;

      window.scrollTo({
        top: Math.max(0, offsetPosition),
        behavior: "smooth",
      });
    }, 100);
  }
}

// Each class item now belongs to its single track and paired track (pairedTrack)
// Example mapping for SAT & TUE days:
// SAT days -> track: "SAT", pairedTrack: "SAT-TUE"
// SUN days -> track: "SUN", pairedTrack: "SUN-WED"
// TUE days -> track: "TUE", pairedTrack: "SAT-TUE"
// WED days -> track: "WED", pairedTrack: "SUN-WED"

// Compute class sequence numbers dynamically for 24-class tracks:
function getPairedClassNo(item) {
  const pairedClasses = ALL_CLASSES.filter(
    (c) => c.pairedTrack === item.pairedTrack,
  );
  return pairedClasses.findIndex((c) => c.id === item.id) + 1;
}

function renderDashboardTimeline() {
  const container = document.getElementById("timeline-container");
  if (!container) return;
  container.innerHTML = "";

  let foundFirstPending = false;

  ALL_CLASSES.forEach((item) => {
    const isPast = isDatePassed(item.dateStr);
    const isDone = completedClasses.has(item.id) || isPast;
    const isOngoing = !isDone && isClassOngoing(item.dateStr);

    const row = document.createElement("div");
    let isFirstPendingItem = false;

    // Check if this is the first upcoming/pending item (after today's ongoing class)
    if (isOngoing) {
      row.id = "ongoing-timeline-item";
    } else if (!isDone && !foundFirstPending) {
      row.id = "first-pending-timeline-item";
      foundFirstPending = true;
      isFirstPendingItem = true;
    }

    row.className = `p-3 rounded-xl border flex items-center justify-between gap-3 text-xs font-semibold transition-all ${isDone
      ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
      : isOngoing
        ? "bg-violet-50/70 border-violet-300 text-slate-900 border-l-4 border-l-violet-600"
        : isFirstPendingItem
          ? "bg-gradient-to-r from-amber-50/90 via-white to-white border-amber-300 text-slate-900 shadow-md shadow-amber-500/10 ring-2 ring-amber-400/50 animate-pulse border-l-4 border-l-amber-500"
          : "bg-white border-slate-200 text-slate-800 shadow-2xs"
      }`;

    row.innerHTML = `
      <div class="flex items-center gap-3">
        <span class="font-extrabold w-14 ${isDone ? "text-emerald-950" : isOngoing ? "text-violet-950" : isFirstPendingItem ? "text-amber-950 font-black" : "text-slate-900"}">${item.month} ${item.dayNum}</span>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded ${isOngoing ? "bg-violet-100 border border-violet-300 text-violet-900" : isFirstPendingItem ? "bg-amber-100 border border-amber-300 text-amber-900" : "bg-slate-100 border border-slate-200 text-slate-700"}">${item.dayName}</span>
        <span class="text-slate-500">Track: <strong>${item.track}</strong> (#${item.classNo})</span>
      </div>
      <div>
        ${isDone
        ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">Completed</span>`
        : isOngoing
          ? `<span class="ongoing-badge px-2.5 py-0.5 rounded-md text-[10px] font-bold text-white">Ongoing</span>`
          : isFirstPendingItem
            ? `<span class="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-500 text-white shadow-xs">Next Up</span>`
            : `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">Scheduled</span>`
      }
      </div>
    `;

    container.appendChild(row);
  });

  // Automatically scroll the timeline container to the highlighted item
  setTimeout(() => {
    const targetItem =
      document.getElementById("ongoing-timeline-item") ||
      document.getElementById("first-pending-timeline-item");
    if (targetItem && container) {
      container.scrollTo({
        top: targetItem.offsetTop - container.offsetTop - 8,
        behavior: "smooth",
      });
    }
  }, 100);
}

function renderDashboard() {
  let trackGrid = document.getElementById("track-cards-grid");
  let timeline = document.getElementById("schedule-timeline");
  let makeupList = document.getElementById("makeup-schedule-list");

  if (isParsingAcademicCalendar) {
    if (trackGrid) {
      trackGrid.innerHTML = Array.from({ length: 4 })
        .map(
          () => `
          <div class="bg-white p-5 rounded-2xl border border-[#171717]/[0.08] space-y-4">
            <div class="flex justify-between"><div class="skeleton-block w-20 h-4"></div><div class="skeleton-block w-12 h-5"></div></div>
            <div class="skeleton-block w-28 h-6"></div>
            <div class="skeleton-block w-full h-2.5"></div>
            <div class="grid grid-cols-6 gap-1.5">${Array.from({ length: 12 }).map(() => `<div class="skeleton-block h-6"></div>`).join("")}</div>
          </div>`,
        )
        .join("");
    }
    if (timeline) {
      timeline.innerHTML = Array.from({ length: 5 })
        .map(() => `<div class="skeleton-block h-10 w-full"></div>`)
        .join("");
    }
    if (makeupList) {
      makeupList.innerHTML = Array.from({ length: 3 })
        .map(() => `<div class="skeleton-block h-12 w-full"></div>`)
        .join("");
    }
    return;
  }

  const total = ALL_CLASSES.length;
  const done = ALL_CLASSES.filter((c) => completedClasses.has(c.id)).length;
  const remaining = Math.max(0, total - done);
  const percentage = total > 0 ? Math.round((done / total) * 100) : 0;

  const ring = document.getElementById("overall-ring");
  if (ring) ring.setAttribute("stroke-dasharray", `${percentage}, 100`);

  const oPct = document.getElementById("overall-percentage");
  const dComp = document.getElementById("dash-completed-total");
  const dTot = document.getElementById("dash-total-classes");
  const dRem = document.getElementById("dash-remaining-desc");
  if (oPct) oPct.innerText = `${percentage}%`;
  if (dComp) dComp.innerText = done;
  if (dTot) dTot.innerText = `/ ${total}`;
  if (dRem) {
    dRem.innerText =
      total > 0
        ? `${remaining} classes remaining for full credit.`
        : "Upload an Academic Calendar PDF to begin.";
  }

  const regularClasses = ALL_CLASSES.filter((c) => !c.isMakeup);
  const makeupClasses = ALL_CLASSES.filter((c) => c.isMakeup);

  const regTotal = regularClasses.length;
  const makeupTotal = makeupClasses.length;
  const regDone = regularClasses.filter((c) =>
    completedClasses.has(c.id),
  ).length;
  const makeupDone = makeupClasses.filter((c) =>
    completedClasses.has(c.id),
  ).length;

  const rLbl = document.getElementById("reg-count-label");
  const rBar = document.getElementById("reg-progress-bar");
  const mLbl = document.getElementById("makeup-count-label");
  const mBar = document.getElementById("makeup-progress-bar");

  if (rLbl) rLbl.innerText = `${regDone}/${regTotal}`;
  if (rBar) rBar.style.width = `${regTotal > 0 ? (regDone / regTotal) * 100 : 0}%`;
  if (mLbl) mLbl.innerText = `${makeupDone}/${makeupTotal}`;
  if (mBar) mBar.style.width = `${makeupTotal > 0 ? (makeupDone / makeupTotal) * 100 : 0}%`;

  let testCnt = 0,
    presCnt = 0,
    assignCnt = 0,
    updCnt = 0;
  userEvaluations.forEach((ev) => {
    if (ev.type === "Class Test") testCnt++;
    if (ev.type === "Presentation") presCnt++;
    if (ev.type === "Assignment Deadline") assignCnt++;
    if (ev.type === "Update") updCnt++;
  });

  const sTest = document.getElementById("sum-tests-count");
  const sPres = document.getElementById("sum-pres-count");
  const sAssign = document.getElementById("sum-assign-count");
  const sUpd = document.getElementById("sum-upd-count");

  if (sTest) sTest.innerText = testCnt;
  if (sPres) sPres.innerText = presCnt;
  if (sAssign) sAssign.innerText = assignCnt;
  if (sUpd) sUpd.innerText = updCnt;

  const trackConfigs = [
    {
      id: "SAT",
      name: "SAT Track",
      total: 12,
      cols: "grid-cols-6",
      tracks: ["SAT"],
    },
    {
      id: "SUN",
      name: "SUN Track",
      total: 12,
      cols: "grid-cols-6",
      tracks: ["SUN"],
    },
    {
      id: "TUE",
      name: "TUE Track",
      total: 12,
      cols: "grid-cols-6",
      tracks: ["TUE"],
    },
    {
      id: "WED",
      name: "WED Track",
      total: 12,
      cols: "grid-cols-6",
      tracks: ["WED"],
    },
    {
      id: "SAT-TUE",
      name: "SAT/TUE Track",
      total: 24,
      cols: "grid-cols-6 sm:grid-cols-12",
      isPaired: true,
      tracks: ["SAT", "TUE"],
    },
    {
      id: "SUN-WED",
      name: "SUN/WED Track",
      total: 24,
      cols: "grid-cols-6 sm:grid-cols-12",
      isPaired: true,
      tracks: ["SUN", "WED"],
    },
  ];

  trackGrid = document.getElementById("track-cards-grid");
  if (!trackGrid) return;
  trackGrid.innerHTML = "";

  const midExamEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "EXAM" && /mid/i.test(e.title),
  );
  const finalExamEvent = ACADEMIC_EVENTS.find(
    (e) => e.category === "EXAM" && /final/i.test(e.title),
  );
  const midStartDateStr = midExamEvent
    ? midExamEvent.dateStr
    : MIDTERM_DAYS[0]
      ? MIDTERM_DAYS[0].dateStr
      : null;
  const finalStartDateStr = finalExamEvent
    ? finalExamEvent.dateStr
    : FINAL_DAYS[0]
      ? FINAL_DAYS[0].dateStr
      : null;

  trackConfigs.forEach((config) => {
    // Collect all class objects matching single or combined track days (includes online/offline makeup)
    const trackClasses = ALL_CLASSES.filter((c) =>
      config.tracks.includes(c.track),
    );

    const trackTotal = trackClasses.length;
    const beforeMidClasses = midStartDateStr
      ? trackClasses.filter((c) => c.dateStr < midStartDateStr)
      : [];
    const afterMidClasses = midStartDateStr
      ? trackClasses.filter(
        (c) =>
          c.dateStr >= midStartDateStr &&
          (!finalStartDateStr || c.dateStr < finalStartDateStr),
      )
      : [];

    const beforeMidTotal = beforeMidClasses.length;
    const beforeMidDone = beforeMidClasses.filter((c) =>
      completedClasses.has(c.id),
    ).length;
    const afterMidTotal = afterMidClasses.length;
    const afterMidDone = afterMidClasses.filter((c) =>
      completedClasses.has(c.id),
    ).length;

    // Calculate completed count dynamically
    const trackDone = trackClasses.filter((c) =>
      completedClasses.has(c.id),
    ).length;
    const remainingCount = trackTotal - trackDone;
    const trackPct = trackTotal > 0 ? Math.round((trackDone / trackTotal) * 100) : 0;

    const card = document.createElement("div");
    card.className = `bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between space-y-4 ${config.isPaired ? "md:col-span-2 lg:col-span-2" : ""
      }`;

    card.innerHTML = `
      <div>
        <div class="flex justify-between items-center mb-2">
          <span class="text-xs font-bold uppercase tracking-wider text-slate-400">${config.id} TRACK</span>
          <span class="text-xs font-bold ${trackDone > 0
        ? "text-emerald-700 bg-emerald-50 border border-emerald-200"
        : "text-slate-900 bg-slate-100"
      } px-2.5 py-0.5 rounded-md">${trackDone} / ${trackTotal}</span>
        </div>
        <h3 class="text-xl font-extrabold text-slate-900">${config.name}</h3>
        <p class="text-xs text-slate-500 mt-0.5">${remainingCount} class${remainingCount === 1 ? "" : "es"} remaining</p>
      </div>

      <div class="space-y-2">
        <div class="flex justify-between text-xs font-semibold">
          <span class="text-slate-500">Progress</span>
          <span class="text-slate-900 font-bold">${trackPct}%</span>
        </div>
        <div class="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
          <div class="h-full bg-brand-600 rounded-full transition-all duration-500" style="width: ${trackPct}%"></div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 pt-1 tabular-nums">
        <div class="px-2.5 py-1.5 rounded-lg bg-[#f4f4f5] border border-[#171717]/[0.08] flex items-center justify-between gap-1 text-[11px]">
          <span class="text-[#737373]">Before Mid</span>
          <span class="font-semibold ${beforeMidTotal > 0 && beforeMidDone === beforeMidTotal ? "text-[#16a34a]" : "text-[#171717]"}">${beforeMidDone}/${beforeMidTotal}</span>
        </div>
        <div class="px-2.5 py-1.5 rounded-lg bg-[#f4f4f5] border border-[#171717]/[0.08] flex items-center justify-between gap-1 text-[11px]">
          <span class="text-[#737373]">After Mid</span>
          <span class="font-semibold ${afterMidTotal > 0 && afterMidDone === afterMidTotal ? "text-[#16a34a]" : "text-[#171717]"}">${afterMidDone}/${afterMidTotal}</span>
        </div>
      </div>

      <div class="grid ${config.cols} gap-1.5 pt-2 border-t border-slate-100">
        ${trackClasses
        .map((c, idx) => {
          const isC = completedClasses.has(c.id);
          const classNum = idx + 1;
          return `
              <div title="${c.month} ${c.dayNum} (${c.dayName}) - Class #${classNum} - ${isC ? "Completed" : "Pending"}" 
                   class="h-6 rounded-md flex items-center justify-center text-[10px] font-bold transition-colors ${isC
              ? "bg-emerald-500 text-white shadow-xs"
              : "bg-slate-100 text-slate-400 border border-slate-200"
            }">
                ${classNum}
              </div>
            `;
        })
        .join("")}
      </div>
    `;

    trackGrid.appendChild(card);
  });

  renderCourseProgressCards();

  // Add inside renderDashboard()
  renderDashboardTimeline();

  timeline = document.getElementById("schedule-timeline");
  if (timeline) {
    timeline.innerHTML = "";
    let foundFirstPending = false;

    ALL_CLASSES.forEach((c) => {
      const isPast = isDatePassed(c.dateStr);
      const isDone = completedClasses.has(c.id) || isPast;
      const isOngoing = !isDone && isClassOngoing(c.dateStr);

      const item = document.createElement("div");
      let isFirstPendingItem = false;

      // Identify and flag today's ongoing class and the first upcoming/pending item
      if (isOngoing) {
        item.id = "ongoing-timeline-item";
      } else if (!isDone && !foundFirstPending) {
        item.id = "first-pending-timeline-item";
        foundFirstPending = true;
        isFirstPendingItem = true;
      }

      item.className = `flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border text-xs transition-all ${isDone
        ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
        : isOngoing
          ? "bg-violet-50/70 border-violet-300 text-slate-900 border-l-4 border-l-violet-600"
          : isFirstPendingItem
            ? "bg-gradient-to-r from-amber-50/90 via-white to-white border-amber-300 text-slate-900 shadow-md shadow-amber-500/10 ring-2 ring-amber-400/50 border-l-4 border-l-amber-500"
            : "bg-slate-50 border-slate-200 text-slate-800"
        }`;

      item.innerHTML = `
        <div class="flex items-center gap-3">
          <span class="font-extrabold w-16 ${isDone ? "text-emerald-950" : isOngoing ? "text-violet-950" : isFirstPendingItem ? "text-amber-950 font-black" : "text-slate-900"}">${c.month} ${c.dayNum}</span>
          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${isOngoing ? "bg-violet-100 border border-violet-300 text-violet-900" : isFirstPendingItem ? "bg-amber-100 border border-amber-300 text-amber-900" : "bg-white border border-slate-200 text-slate-700"}">${c.dayName}</span>
          <span class="text-slate-600 font-medium">Track: <strong class="text-slate-800">${c.track}</strong> (#${c.classNo})</span>
        </div>
        <div>
          ${isDone
          ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">Completed</span>`
          : isOngoing
            ? `<span class="ongoing-badge px-2.5 py-0.5 rounded-md text-[10px] font-bold text-white">Ongoing</span>`
            : isFirstPendingItem
              ? `<span class="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-500 text-white shadow-xs">Next Up</span>`
              : `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">Scheduled</span>`
        }
        </div>
      `;

      timeline.appendChild(item);
    });

    // Auto-scroll the timeline container to today's ongoing class or the first pending item
    setTimeout(() => {
      const targetItem =
        document.getElementById("ongoing-timeline-item") ||
        document.getElementById("first-pending-timeline-item");
      if (targetItem && timeline) {
        timeline.scrollTo({
          top: targetItem.offsetTop - timeline.offsetTop - 8,
          behavior: "smooth",
        });
      }
    }, 100);
  }

  makeupList = document.getElementById("makeup-schedule-list");
  if (makeupList) {
    makeupList.innerHTML = "";
    makeupClasses.forEach((c) => {
      const isDone = completedClasses.has(c.id);
      const item = document.createElement("div");
      item.className = `p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${isDone ? "bg-emerald-50 border-emerald-200" : "bg-amber-50/50 border-amber-200"}`;
      item.innerHTML = `
        <div class="flex items-center gap-3">
          <div class="p-2 rounded-lg bg-amber-100 text-amber-700">
            <i data-lucide="video" class="w-4 h-4"></i>
          </div>
          <div>
            <h4 class="font-bold text-xs text-slate-900">${c.month} ${c.dayNum} (${c.dayName})</h4>
            <p class="text-[11px] text-slate-500 mt-0.5">Counts as ${c.makeupFor} Class #${c.classNo}</p>
          </div>
        </div>
        <span class="px-3 py-1.5 rounded-lg text-xs font-semibold ${isDone ? "bg-emerald-600 text-white" : "bg-amber-100 text-amber-800"}">
          ${isDone ? "Completed" : "Upcoming"}
        </span>
      `;
      makeupList.appendChild(item);
    });
  }

  lucide.createIcons();
}

function openEvalModal(dateId, dateDisplay, event) {
  if (event) event.stopPropagation();
  if (!requireRoleSelected("Select your role before adding assessments.")) return;
  const classObj = ALL_CLASSES.find((c) => c.id === dateId);

  // Prevent opening modal for past dates
  if (classObj && isDatePassed(classObj.dateStr)) {
    return;
  }

  const dId = document.getElementById("eval-date-id");
  const dStr = document.getElementById("eval-date-str");
  const dDisp = document.getElementById("eval-date-display");
  const modal = document.getElementById("eval-modal");

  if (dId) dId.value = dateId;
  if (dStr) dStr.value = classObj ? classObj.dateStr : ALL_CLASSES[0]?.dateStr || "";
  if (dDisp) dDisp.value = dateDisplay;
  if (modal) modal.classList.remove("hidden");
}

function closeEvalModal() {
  const modal = document.getElementById("eval-modal");
  const form = document.getElementById("eval-form");
  if (modal) modal.classList.add("hidden");
  if (form) form.reset();
}

function saveEvaluation(e) {
  e.preventDefault();
  if (!requireRoleSelected("Select your role before adding assessments.")) return;
  const dateId = document.getElementById("eval-date-id").value;
  const dateStr = document.getElementById("eval-date-str").value;
  const code = document.getElementById("eval-code").value.trim().toUpperCase();
  const title = document.getElementById("eval-course-title").value.trim();
  const type = document.getElementById("eval-type").value;
  const desc = document.getElementById("eval-desc").value.trim();

  const newEval = {
    id: "eval-" + Date.now(),
    dateId,
    dateStr,
    code,
    title,
    type,
    desc,
  };

  userEvaluations.push(newEval);
  saveState();
  closeEvalModal();
  renderCalendar();
  renderEvaluations();
  renderDashboard();
}

function normalizeQuickEvalType(rawType) {
  const t = rawType.trim().toLowerCase();
  if (/^(ct|quiz|test|class\s*test)$/i.test(t)) return "Class Test";
  if (/^(pres|presentation|demo)$/i.test(t)) return "Presentation";
  if (/^(assign|assignment|assignment\s*deadline|hw|deadline)$/i.test(t))
    return "Assignment Deadline";
  if (/^(upd|update|lab|lab\s*task)$/i.test(t)) return "Update";
  return null;
}

function findClassByQuickDate(rawDate) {
  const cleaned = rawDate.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return ALL_CLASSES.find((c) => c.dateStr === cleaned) || null;
  }

  let m = cleaned.match(
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})(?:\s+\d{4})?$/i,
  );
  if (!m) {
    const rev = cleaned.match(
      /^(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+\d{4})?$/i,
    );
    if (rev) m = [rev[0], rev[2], rev[1]];
  }
  if (!m) return null;

  const monthKey = m[1].slice(0, 3).toUpperCase();
  const dayNum = parseInt(m[2], 10);
  return (
    ALL_CLASSES.find((c) => c.month === monthKey && c.dayNum === dayNum) || null
  );
}

function showQuickEvalFeedback(msg, isError) {
  const el = document.getElementById("quick-eval-feedback");
  if (!el) return;
  el.textContent = msg;
  el.className = isError
    ? "text-[11px] text-[#dc2626] font-medium"
    : "text-[11px] text-[#16a34a] font-medium";
}

function quickAddAssessment(event) {
  event.preventDefault();
  if (!requireRoleSelected("Select your role before adding assessments.")) return;
  const inputEl = document.getElementById("quick-eval-input");
  if (!inputEl) return;

  const raw = inputEl.value.trim();
  if (!raw) {
    showQuickEvalFeedback(
      "Enter: Course Title - Type - Date - Topic (e.g. AI - Class Test - Dec 29 - Monte Carlo)",
      true,
    );
    return;
  }

  const parts = raw.split(/\s*[-–]\s*/);
  if (parts.length < 4) {
    showQuickEvalFeedback(
      "Expected 4 parts separated by '-': Course Title - Type - Date - Topic",
      true,
    );
    return;
  }

  const title = parts[0].trim();
  const normalizedType = normalizeQuickEvalType(parts[1]);
  const classObj = findClassByQuickDate(parts[2]);
  const desc = parts.slice(3).join(" - ").trim();

  if (!title || !desc) {
    showQuickEvalFeedback("Course title and topic cannot be empty.", true);
    return;
  }

  if (!normalizedType) {
    showQuickEvalFeedback(
      `Unknown type "${parts[1].trim()}". Use: Class Test, Presentation, Assignment Deadline, or Update.`,
      true,
    );
    return;
  }

  if (!classObj) {
    showQuickEvalFeedback(
      `No scheduled class tile found for "${parts[2].trim()}".`,
      true,
    );
    return;
  }

  if (completedClasses.has(classObj.id) || isDatePassed(classObj.dateStr)) {
    showQuickEvalFeedback(
      `${classObj.month} ${classObj.dayNum} is already completed & locked.`,
      true,
    );
    return;
  }

  userEvaluations.push({
    id: "eval-" + Date.now(),
    dateId: classObj.id,
    dateStr: classObj.dateStr,
    code: "",
    title,
    type: normalizedType,
    desc,
  });

  saveState();
  renderCalendar();
  renderEvaluations();
  renderDashboard();

  inputEl.value = "";
  showQuickEvalFeedback(
    `Added "${title}: ${desc}" (${normalizedType}) to ${classObj.month} ${classObj.dayNum}.`,
    false,
  );
}

function openEditEvalModal(evalId, event) {
  if (event) event.stopPropagation();
  const ev = userEvaluations.find((e) => e.id === evalId);
  if (!ev) return;

  const classObj = ALL_CLASSES.find((c) => c.id === ev.dateId);
  if (isDatePassed(ev.dateStr) || (classObj && completedClasses.has(classObj.id))) {
    return;
  }
  const dateDisplay = classObj
    ? `${classObj.month} ${classObj.dayNum}, 2026`
    : ev.dateStr;

  document.getElementById("edit-eval-id").value = ev.id;
  document.getElementById("edit-eval-date-display").value = dateDisplay;
  document.getElementById("edit-eval-code").value = ev.code || "";
  document.getElementById("edit-eval-type").value = ev.type || "Class Test";
  document.getElementById("edit-eval-course-title").value = ev.title || "";
  document.getElementById("edit-eval-desc").value = ev.desc || "";

  const modal = document.getElementById("eval-edit-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeEditEvalModal() {
  const modal = document.getElementById("eval-edit-modal");
  const form = document.getElementById("eval-edit-form");
  if (modal) modal.classList.add("hidden");
  if (form) form.reset();
}

function updateEvaluation(e) {
  e.preventDefault();
  const evalId = document.getElementById("edit-eval-id").value;
  const ev = userEvaluations.find((item) => item.id === evalId);

  if (ev) {
    ev.code = document
      .getElementById("edit-eval-code")
      .value.trim()
      .toUpperCase();
    ev.type = document.getElementById("edit-eval-type").value;
    ev.title = document.getElementById("edit-eval-course-title").value.trim();
    ev.desc = document.getElementById("edit-eval-desc").value.trim();

    saveState();
    renderCalendar();
    renderEvaluations();
    renderDashboard();
  }
  closeEditEvalModal();
}

function confirmDeleteEvaluation() {
  const evalId = document.getElementById("edit-eval-id").value;
  userEvaluations = userEvaluations.filter((e) => e.id !== evalId);
  saveState();
  closeEditEvalModal();
  renderCalendar();
  renderEvaluations();
  renderDashboard();
}

function openMeetingModal(tileId, dateDisplay, event) {
  if (event) event.stopPropagation();
  const classObj = ALL_CLASSES.find((c) => c.id === tileId);

  // Prevent adding meeting links for past dates
  if (classObj && isDatePassed(classObj.dateStr)) {
    return;
  }

  const mId = document.getElementById("meeting-tile-id");
  const mDisp = document.getElementById("meeting-tile-display");
  const mUrl = document.getElementById("meeting-url");
  const mAlias = document.getElementById("meeting-alias");
  const btnRemove = document.getElementById("btn-remove-link");
  const modal = document.getElementById("meeting-modal");

  if (mId) mId.value = tileId;
  if (mDisp) mDisp.value = dateDisplay;

  const existing = makeupMeetingLinks[tileId];
  if (existing) {
    if (mUrl) mUrl.value = existing.url || "";
    if (mAlias) mAlias.value = existing.alias || "";
    if (btnRemove) btnRemove.classList.remove("hidden");
  } else {
    if (mUrl) mUrl.value = "";
    if (mAlias) mAlias.value = "";
    if (btnRemove) btnRemove.classList.add("hidden");
  }

  if (modal) modal.classList.remove("hidden");
}

function closeMeetingModal() {
  const modal = document.getElementById("meeting-modal");
  const form = document.getElementById("meeting-form");
  if (modal) modal.classList.add("hidden");
  if (form) form.reset();
}

function saveMeetingLink(e) {
  e.preventDefault();
  const tileId = document.getElementById("meeting-tile-id").value;
  const url = document.getElementById("meeting-url").value.trim();
  const alias = document.getElementById("meeting-alias").value.trim();

  if (url) {
    makeupMeetingLinks[tileId] = { url, alias };
    saveState();
    renderCalendar();
  }
  closeMeetingModal();
}

function removeMeetingLink() {
  const tileId = document.getElementById("meeting-tile-id").value;
  if (makeupMeetingLinks[tileId]) {
    delete makeupMeetingLinks[tileId];
    saveState();
    renderCalendar();
  }
  closeMeetingModal();
}

function filterEvaluations(type) {
  currentEvalFilter = type;
  document.querySelectorAll(".eval-f-btn").forEach((btn) => {
    btn.className =
      "eval-f-btn px-3 py-1.5 rounded-lg text-xs font-medium border transition-all bg-white text-slate-600 border-slate-200 hover:bg-slate-50";
  });

  let btnId = "eval-filter-ALL";
  if (type === "Class Test") btnId = "eval-filter-Test";
  if (type === "Presentation") btnId = "eval-filter-Pres";
  if (type === "Assignment Deadline") btnId = "eval-filter-Assign";
  if (type === "Update") btnId = "eval-filter-Upd";
  if (type === "Exam/Duty") btnId = "eval-filter-ExamDuty";

  const activeBtn = document.getElementById(btnId);
  if (activeBtn) {
    activeBtn.className =
      "eval-f-btn px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all bg-slate-800 text-white border-slate-800 shadow-sm";
  }
  renderEvaluations();
}

function setStatusFilter(status) {
  currentEvalStatusFilter = status;
  document.querySelectorAll(".eval-status-btn").forEach((btn) => {
    btn.className =
      "eval-status-btn px-3 py-1 rounded-xl text-xs font-semibold border transition-all bg-white text-slate-700 border-slate-200 hover:bg-slate-50";
  });

  const activeBtn = document.getElementById(`eval-status-${status}`);
  if (activeBtn) {
    activeBtn.className =
      "eval-status-btn px-3 py-1 rounded-xl text-xs font-bold border transition-all bg-brand-600 text-white border-brand-600 shadow-sm";
  }
  renderEvaluations();
}

function setUrgencyFilter(urgency) {
  currentEvalUrgencyFilter = urgency;
  document.querySelectorAll(".eval-urgency-btn").forEach((btn) => {
    btn.className =
      "eval-urgency-btn px-3 py-1 rounded-xl text-xs font-semibold border transition-all bg-white text-slate-700 border-slate-200 hover:bg-slate-50";
  });

  const activeBtn = document.getElementById(`eval-urgency-${urgency}`);
  if (activeBtn) {
    activeBtn.className =
      "eval-urgency-btn px-3 py-1 rounded-xl text-xs font-bold border transition-all bg-brand-600 text-white border-brand-600 shadow-sm";
  }
  renderEvaluations();
}

function toggleSection(secId) {
  const sec = document.getElementById(secId);
  const arrow = document.getElementById(secId + "-arrow");
  if (sec) {
    sec.classList.toggle("hidden");
    if (arrow) arrow.classList.toggle("rotate-180");
  }
}

function isBdtCutoffPassed(dateStr, cutoffTime) {
  if (!dateStr) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const [cutH, cutM] = (cutoffTime || scheduleSettings.cutoffTime || "16:30")
    .split(":")
    .map(Number);
  // BDT is UTC+6
  const cutoffUtcMs = Date.UTC(y, m - 1, d, cutH - 6, cutM, 0, 0);
  return Date.now() >= cutoffUtcMs;
}

function shouldExpandExamSchedule(daysList) {
  if (!daysList || daysList.length === 0) return false;
  const sortedDates = daysList
    .map((d) => d && d.dateStr)
    .filter(Boolean)
    .sort();
  if (sortedDates.length === 0) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const startDate = new Date(sortedDates[0]);
  startDate.setHours(0, 0, 0, 0);
  const daysUntilStart = Math.ceil((startDate - today) / (1000 * 60 * 60 * 24));

  const lastDayStr = sortedDates[sortedDates.length - 1];
  return (
    daysUntilStart <= 10 &&
    !isBdtCutoffPassed(lastDayStr, scheduleSettings.cutoffTime || "16:30")
  );
}

function navigateToExamSection(sectionId) {
  // Switch to Assessments tab
  switchPage("assessments");

  // Expand the target exam section
  setTimeout(() => {
    const sec = document.getElementById(sectionId);
    const arrow = document.getElementById(sectionId + "-arrow");
    if (sec && sec.classList.contains("hidden")) {
      sec.classList.remove("hidden");
      if (arrow) arrow.classList.add("rotate-180");
    }
    // Scroll to it
    if (sec) {
      const headerEl = document.querySelector("header");
      const headerOffset = (headerEl ? headerEl.getBoundingClientRect().height : 80) + 16;
      const parent = sec.closest(".glass-card");
      const target = parent || sec;
      const top = target.getBoundingClientRect().top + window.pageYOffset - headerOffset;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }, 150);
}

// Configure PDF.js worker if loaded
if (typeof pdfjsLib !== "undefined" && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

function parsePdfExamDate(rawDate) {
  const m = rawDate
    .replace(/\s+/g, " ")
    .match(
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s*(\d{4})\b/i,
    );
  if (!m) return null;
  const monthMap = {
    jan: "01",
    feb: "02",
    mar: "03",
    apr: "04",
    may: "05",
    jun: "06",
    jul: "07",
    aug: "08",
    sep: "09",
    oct: "10",
    nov: "11",
    dec: "12",
  };
  const mm = monthMap[m[1].toLowerCase().slice(0, 3)];
  const dd = String(parseInt(m[2], 10)).padStart(2, "0");
  return `${m[3]}-${mm}-${dd}`;
}

function normalizeExamTimeSlot(rawTime) {
  const cleaned = rawTime.replace(/\s+/g, " ").trim();
  if (/0?9:00\s*AM/i.test(cleaned)) return "9:00 AM – 11:00 AM";
  if (/11:45\s*AM/i.test(cleaned)) return "11:45 AM – 1:45 PM";
  if (/0?2:30\s*PM/i.test(cleaned)) return "2:30 PM – 4:30 PM";
  return cleaned;
}

function groupPdfItemsIntoLines(items) {
  const sorted = items
    .map((it) => ({
      str: (it.str || "").trim(),
      x: it.transform[4],
      y: it.transform[5],
    }))
    .filter((it) => it.str.length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  sorted.forEach((it) => {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine.y - it.y) <= 4.5) {
      lastLine.items.push(it);
    } else {
      lines.push({ y: it.y, items: [it] });
    }
  });
  lines.forEach((line) => line.items.sort((a, b) => a.x - b.x));
  return lines;
}

function detectInvigilationColumns(lines) {
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].items.map((it) => it.str).join(" ");
    if (/Course\s*Code/i.test(text) && /Exam\s*Time|Time/i.test(text)) {
      // Combine header items from adjacent wrapped header lines within ±18px
      const headerY = lines[i].y;
      const headerItems = lines
        .filter((l) => Math.abs(l.y - headerY) <= 18)
        .flatMap((l) => l.items);

      const findColX = (pattern) => {
        const match = headerItems.find((it) => pattern.test(it.str));
        return match ? match.x : null;
      };

      const cols = [
        { key: "date", x: findColX(/^(Exam|Date)$/i) ?? findColX(/Exam\s*Date/i) ?? 0 },
        { key: "time", x: findColX(/Exam\s*Time|^Time$/i) },
        { key: "code", x: findColX(/Course\s*Code|^Code$/i) },
        { key: "title", x: findColX(/Course\s*Title|^Title$/i) },
        { key: "section", x: findColX(/^Section$/i) },
        { key: "teacher", x: findColX(/^Teacher$/i) },
        { key: "room", x: findColX(/^Room/i) },
        { key: "std", x: findColX(/^Std|Count/i) },
        { key: "dept", x: findColX(/^Dept/i) },
      ].filter((c) => c.x !== null);

      cols.sort((a, b) => a.x - b.x);
      const minHeaderY = Math.min(
        ...lines
          .filter((l) => Math.abs(l.y - headerY) <= 18)
          .map((l) => l.y),
      );
      return { cols, startAfterY: minHeaderY - 4 };
    }
  }
  return null;
}

function assignItemToColumn(x, cols) {
  let matched = cols[0].key;
  for (let i = 0; i < cols.length; i++) {
    if (x >= cols[i].x - 8) {
      matched = cols[i].key;
    }
  }
  return matched;
}

async function parseInvigilationPdf(file) {
  if (typeof pdfjsLib === "undefined") {
    throw new Error("PDF.js library failed to load.");
  }

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const parsedRows = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const lines = groupPdfItemsIntoLines(textContent.items);
    const headerInfo = detectInvigilationColumns(lines);
    if (!headerInfo) continue;

    const { cols, startAfterY } = headerInfo;
    let currentRow = null;

    lines.forEach((line) => {
      if (line.y >= startAfterY) return;

      const lineBuckets = {};
      line.items.forEach((it) => {
        const colKey = assignItemToColumn(it.x, cols);
        lineBuckets[colKey] = lineBuckets[colKey]
          ? `${lineBuckets[colKey]} ${it.str}`
          : it.str;
      });

      const dateCell = (lineBuckets.date || "").trim();
      const startsNewRow = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}/i.test(
        dateCell,
      );

      if (startsNewRow) {
        if (currentRow) parsedRows.push(currentRow);
        currentRow = {
          date: dateCell,
          time: lineBuckets.time || "",
          code: lineBuckets.code || "",
          room: lineBuckets.room || "",
          dept: lineBuckets.dept || "",
        };
      } else if (currentRow) {
        if (lineBuckets.date) currentRow.date += " " + lineBuckets.date;
        if (lineBuckets.time) currentRow.time += " " + lineBuckets.time;
        if (lineBuckets.code) currentRow.code += " " + lineBuckets.code;
        if (lineBuckets.room) currentRow.room += " " + lineBuckets.room;
        if (lineBuckets.dept) currentRow.dept += " " + lineBuckets.dept;
      }
    });

    if (currentRow) parsedRows.push(currentRow);
  }

  return parsedRows
    .map((r) => ({
      dateStr: parsePdfExamDate(r.date),
      slot: normalizeExamTimeSlot(r.time),
      courseCode: r.code.replace(/\s+/g, " ").trim(),
      room: r.room.replace(/\s+/g, " ").trim(),
      dept: r.dept.replace(/\s+/g, " ").trim(),
    }))
    .filter((r) => r.dateStr && r.slot);
}

function isExamWindowCompleted(examType) {
  const daysList = examType === "midterm" ? MIDTERM_DAYS : FINAL_DAYS;
  const lastDate = (daysList || [])
    .map((d) => d && d.dateStr)
    .filter(Boolean)
    .sort()
    .pop();
  return Boolean(lastDate && isBdtCutoffPassed(lastDate));
}

function syncExamUploadDisabledState(examType, isDone) {
  const dropzone = document.getElementById(`${examType}-upload-dropzone`);
  const label = document.getElementById(`${examType}-upload-label`);
  const input = document.getElementById(`${examType}-upload-input`);
  const hint = document.getElementById(`${examType}-upload-hint`);

  if (input) input.disabled = Boolean(isDone);
  if (dropzone) {
    dropzone.dataset.disabled = isDone ? "true" : "false";
    dropzone.classList.toggle("opacity-60", Boolean(isDone));
    dropzone.classList.toggle("cursor-not-allowed", Boolean(isDone));
    if (isDone) dropzone.classList.remove("dropzone-active");
  }
  if (label) {
    label.classList.toggle("opacity-50", Boolean(isDone));
    label.classList.toggle("cursor-not-allowed", Boolean(isDone));
    label.classList.toggle("pointer-events-none", Boolean(isDone));
    label.classList.toggle("cursor-pointer", !isDone);
    label.classList.toggle("hover:bg-[#e4e4e7]", !isDone);
  }
  if (hint) {
    const hintTextEl = hint.querySelector("span");
    const defaultMsg =
      examType === "midterm"
        ? "Click or drag & drop mid-term invigilation PDF"
        : "Click or drag & drop final invigilation PDF";
    if (hintTextEl) {
      hintTextEl.textContent = isDone
        ? "Exam completed — PDF upload disabled"
        : defaultMsg;
    }
  }
}

async function handleScheduleUpload(input, examType) {
  if (!requireRoleSelected("Select your role before uploading materials.")) {
    if (input) input.value = "";
    return;
  }
  if (isExamWindowCompleted(examType)) {
    if (input) input.value = "";
    return;
  }
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];
  const preview = document.getElementById(examType + "-upload-preview");
  const nameEl = document.getElementById(examType + "-upload-name");
  const statusEl = document.getElementById(examType + "-upload-status");

  if (preview && nameEl) {
    nameEl.textContent = file.name;
    preview.classList.remove("hidden");
  }
  if (statusEl) {
    statusEl.textContent = "• Parsing PDF...";
    statusEl.className = "text-[11px] text-[#0284c7] truncate";
  }
  lucide.createIcons();

  try {
    const duties = await parseInvigilationPdf(file);
    const targetDays = examType === "midterm" ? MIDTERM_DAYS : FINAL_DAYS;
    const slotOrder = [
      "9:00 AM – 11:00 AM",
      "11:45 AM – 1:45 PM",
      "2:30 PM – 4:30 PM",
    ];

    const groupedByDayId = {};
    duties.forEach((duty) => {
      const matchedDay = targetDays.find((d) => d.dateStr === duty.dateStr);
      if (!matchedDay) return;
      if (!groupedByDayId[matchedDay.id]) groupedByDayId[matchedDay.id] = [];
      groupedByDayId[matchedDay.id].push(duty);
    });

    const matchedDayIds = Object.keys(groupedByDayId);
    if (matchedDayIds.length === 0) {
      if (statusEl) {
        statusEl.textContent = `• No ${examType === "midterm" ? "Mid-Term" : "Final"} dates matched`;
        statusEl.className = "text-[11px] text-[#dc2626] truncate";
      }
      return;
    }

    // Clear previous duties for this exam window before applying the newly uploaded schedule
    targetDays.forEach((d) => {
      if (facultyExamDuties[d.id]) delete facultyExamDuties[d.id];
    });

    let totalDutiesImported = 0;
    matchedDayIds.forEach((dayId) => {
      const dayDuties = groupedByDayId[dayId];
      totalDutiesImported += dayDuties.length;

      const uniqueSlots = Array.from(new Set(dayDuties.map((d) => d.slot))).sort(
        (a, b) => {
          const ia = slotOrder.indexOf(a);
          const ib = slotOrder.indexOf(b);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        },
      );

      facultyExamDuties[dayId] = {
        count: dayDuties.length,
        slots: uniqueSlots,
        fromPdf: true,
        details: dayDuties.map((d) => ({
          courseCode: d.courseCode,
          dept: d.dept,
          room: d.room,
          slot: d.slot,
        })),
      };
    });

    saveState();
    renderEvaluations();

    if (statusEl) {
      statusEl.textContent = `• Imported ${totalDutiesImported} ${totalDutiesImported === 1 ? "duty" : "duties"} across ${matchedDayIds.length} ${matchedDayIds.length === 1 ? "day" : "days"}`;
      statusEl.className = "text-[11px] text-[#16a34a] font-medium truncate";
    }
  } catch (err) {
    console.error("Failed parsing schedule PDF:", err);
    if (statusEl) {
      statusEl.textContent = "• Could not parse PDF";
      statusEl.className = "text-[11px] text-[#dc2626] truncate";
    }
  }
}

function clearScheduleUpload(examType) {
  const preview = document.getElementById(examType + "-upload-preview");
  const statusEl = document.getElementById(examType + "-upload-status");
  if (preview) preview.classList.add("hidden");
  if (statusEl) statusEl.textContent = "";
  const section = examType === "midterm" ? "midterm-section" : "final-section";
  const sec = document.getElementById(section);
  if (sec) {
    const fileInput = sec.querySelector('input[type="file"]');
    if (fileInput) fileInput.value = "";
  }
}

function applyDefaultExamSectionState() {
  [
    { secId: "midterm-section", days: MIDTERM_DAYS },
    { secId: "final-section", days: FINAL_DAYS },
  ].forEach(({ secId, days }) => {
    const sec = document.getElementById(secId);
    const arrow = document.getElementById(secId + "-arrow");
    if (!sec) return;
    const expand = shouldExpandExamSchedule(days);
    sec.classList.toggle("hidden", !expand);
    if (arrow) arrow.classList.toggle("rotate-180", expand);
  });
}

function findExamDayById(dayId) {
  return [...MIDTERM_DAYS, ...FINAL_DAYS].find((d) => d.id === dayId);
}

function openStudentExamModal(dayId) {
  if (!requireRoleSelected("Select your role before adding exam entries.")) return;
  const day = findExamDayById(dayId);
  if (!day || completedExams.has(day.id) || isDatePassed(day.dateStr)) return;
  document.getElementById("student-exam-day-id").value = day.id;
  document.getElementById("student-exam-day-display").value =
    `Day ${day.dayNo}: ${day.display}`;
  document.getElementById("student-exam-course").value = "";
  document.getElementById("student-exam-slot").selectedIndex = 0;
  const modal = document.getElementById("student-exam-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeStudentExamModal() {
  const modal = document.getElementById("student-exam-modal");
  if (modal) modal.classList.add("hidden");
}

function saveStudentExam(event) {
  event.preventDefault();
  const dayId = document.getElementById("student-exam-day-id").value;
  const course = document.getElementById("student-exam-course").value.trim();
  const slot = document.getElementById("student-exam-slot").value;
  if (!dayId || !course || !slot) return;

  if (!Array.isArray(studentExamEntries[dayId])) {
    studentExamEntries[dayId] = [];
  }
  studentExamEntries[dayId].push({
    id: "se-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    course,
    slot,
  });

  saveState();
  closeStudentExamModal();
  renderEvaluations();
}

function removeStudentExam(dayId, entryId) {
  const day = findExamDayById(dayId);
  if (day && (completedExams.has(day.id) || isDatePassed(day.dateStr))) return;
  if (!Array.isArray(studentExamEntries[dayId])) return;
  studentExamEntries[dayId] = studentExamEntries[dayId].filter(
    (entry) => entry.id !== entryId,
  );
  if (studentExamEntries[dayId].length === 0) {
    delete studentExamEntries[dayId];
  }
  saveState();
  renderEvaluations();
}

function syncFacultyDutySlotCheckboxes() {
  const countInput = document.getElementById("faculty-duty-count");
  let maxCount = parseInt(countInput ? countInput.value : "1", 10);
  if (isNaN(maxCount) || maxCount < 1) maxCount = 1;
  if (maxCount > 3) maxCount = 3;

  const checkboxes = Array.from(
    document.querySelectorAll('input[name="faculty-duty-slot"]'),
  );
  let checkedBoxes = checkboxes.filter((cb) => cb.checked);

  // If duty count was lowered below current selections, uncheck extras from the end
  while (checkedBoxes.length > maxCount) {
    const extra = checkedBoxes.pop();
    if (extra) extra.checked = false;
  }

  const atLimit = checkedBoxes.length >= maxCount;
  checkboxes.forEach((cb) => {
    const shouldDisable = atLimit && !cb.checked;
    cb.disabled = shouldDisable;
    const label = cb.closest("label");
    if (label) {
      label.classList.toggle("opacity-50", shouldDisable);
      label.classList.toggle("cursor-not-allowed", shouldDisable);
    }
  });

  const hint = document.getElementById("faculty-duty-slot-hint");
  if (hint) {
    hint.textContent = `(Select ${maxCount} slot${maxCount === 1 ? "" : "s"} — ${checkedBoxes.length}/${maxCount} selected)`;
  }
}

function openFacultyDutyModal(dayId) {
  if (!requireRoleSelected("Select your role before adding faculty duties.")) return;
  const day = findExamDayById(dayId);
  if (!day || completedExams.has(day.id) || isDatePassed(day.dateStr)) return;
  document.getElementById("faculty-duty-day-id").value = day.id;
  document.getElementById("faculty-duty-day-display").value =
    `Day ${day.dayNo}: ${day.display}`;

  const existing = facultyExamDuties[dayId];
  document.getElementById("faculty-duty-count").value = existing
    ? existing.count
    : 1;

  const checkboxes = document.querySelectorAll(
    'input[name="faculty-duty-slot"]',
  );
  checkboxes.forEach((cb) => {
    cb.checked = existing && Array.isArray(existing.slots)
      ? existing.slots.includes(cb.value)
      : false;
  });

  syncFacultyDutySlotCheckboxes();

  const clearBtn = document.getElementById("btn-clear-faculty-duty");
  if (clearBtn) clearBtn.classList.toggle("hidden", !existing);

  const modal = document.getElementById("faculty-duty-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeFacultyDutyModal() {
  const modal = document.getElementById("faculty-duty-modal");
  if (modal) modal.classList.add("hidden");
}

function saveFacultyDuty(event) {
  event.preventDefault();
  const dayId = document.getElementById("faculty-duty-day-id").value;
  const count = parseInt(
    document.getElementById("faculty-duty-count").value,
    10,
  );
  const selectedSlots = Array.from(
    document.querySelectorAll('input[name="faculty-duty-slot"]:checked'),
  ).map((cb) => cb.value);

  if (!dayId || isNaN(count) || count < 1 || count > 3) return;
  if (selectedSlots.length !== count) {
    alert(
      `Please select exactly ${count} duty time slot${count === 1 ? "" : "s"}.`,
    );
    return;
  }

  const existingDetails =
    facultyExamDuties[dayId] && Array.isArray(facultyExamDuties[dayId].details)
      ? facultyExamDuties[dayId].details.filter((det) =>
        selectedSlots.includes(det.slot),
      )
      : null;

  facultyExamDuties[dayId] = {
    count,
    slots: selectedSlots,
    ...(existingDetails && existingDetails.length > 0
      ? { details: existingDetails }
      : {}),
  };

  saveState();
  closeFacultyDutyModal();
  renderEvaluations();
}

function clearFacultyDuty() {
  const dayId = document.getElementById("faculty-duty-day-id").value;
  if (dayId && facultyExamDuties[dayId]) {
    delete facultyExamDuties[dayId];
    saveState();
  }
  closeFacultyDutyModal();
  renderEvaluations();
}

function isPdfImportedDuty(duty) {
  return Boolean(
    duty &&
    (duty.fromPdf || (Array.isArray(duty.details) && duty.details.length > 0)),
  );
}

function renderExamDaysList(containerEl, daysList, today) {
  if (!containerEl) return;
  containerEl.innerHTML = "";

  daysList.forEach((d) => {
    const isDone = completedExams.has(d.id) || isDatePassed(d.dateStr);
    const targetDate = new Date(d.dateStr);
    targetDate.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));

    const urgencyClass =
      diffDays < 7
        ? "bg-rose-100 text-rose-800 border-rose-300 font-medium"
        : diffDays <= 14
          ? "bg-amber-100 text-amber-800 border-amber-300 font-medium"
          : "bg-emerald-100 text-emerald-800 border-emerald-300 font-medium";
    const urgencyBadge = isDone
      ? "Completed (Auto)"
      : diffDays < 0
        ? "Passed"
        : diffDays === 0
          ? "Today"
          : `${diffDays} Days (${diffDays < 7 ? "Very Important" : diffDays <= 14 ? "Prepare" : "Plan"})`;

    const studentEntries = studentExamEntries[d.id] || [];
    const facultyDuty = facultyExamDuties[d.id];

    const studentHtml =
      studentEntries.length > 0
        ? `<div class="mt-2 pt-2 border-t border-slate-200 space-y-1">
            ${studentEntries
          .map(
            (entry) => `
              <div class="flex items-center justify-between gap-2 text-[11px] bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200">
                <span class="text-slate-800 font-medium">${entry.course} <span class="text-slate-500 font-mono">(${entry.slot})</span></span>
                ${isDone ? "" : `<button onclick="removeStudentExam('${d.id}', '${entry.id}')" class="text-rose-600 hover:text-rose-800 font-medium px-1" title="Remove">×</button>`}
              </div>`,
          )
          .join("")}
          </div>`
        : "";

    const dutyDetails =
      facultyDuty && Array.isArray(facultyDuty.details)
        ? facultyDuty.details
        : [];
    const detailsToggleBtn =
      dutyDetails.length > 0
        ? `<button
            type="button"
            onclick="toggleSection('duty-details-${d.id}')"
            class="inline-flex items-center gap-1 text-[11px] font-medium text-amber-900 bg-white/80 hover:bg-white px-2 py-0.5 rounded border border-amber-300/70 shrink-0 transition-colors cursor-pointer"
          >
            <span>Details (${dutyDetails.length})</span>
            <i id="duty-details-${d.id}-arrow" data-lucide="chevron-down" class="w-3 h-3 transform transition-transform"></i>
          </button>`
        : "";
    const detailsListHtml =
      dutyDetails.length > 0
        ? `<div id="duty-details-${d.id}" class="hidden mt-1.5 space-y-1">
            ${dutyDetails
          .map(
            (det) => `
                  <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-amber-200/80">
                    <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span class="font-medium text-slate-900">${det.courseCode || "Course N/A"}</span>
                      ${det.dept ? `<span class="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">${det.dept}</span>` : ""}
                      ${det.room ? `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-100/70 text-amber-900 border border-amber-200">Room ${det.room}</span>` : ""}
                    </div>
                    <span class="text-[10px] font-mono text-slate-500 shrink-0">${det.slot}</span>
                  </div>`,
          )
          .join("")}
          </div>`
        : "";

    const facultyHtml = facultyDuty
      ? `<div class="mt-2 pt-2 border-t border-slate-200">
          <div class="text-[11px] bg-amber-50 text-amber-900 px-2.5 py-1.5 rounded-lg border border-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span><strong>Faculty Duty:</strong> ${facultyDuty.count} ${facultyDuty.count === 1 ? "duty" : "duties"} — <span class="font-mono">${facultyDuty.slots.join(", ")}</span></span>
            ${detailsToggleBtn}
          </div>
          ${detailsListHtml}
        </div>`
      : "";

    const isUnselectedRole = !hasSelectedRole();
    const isFacultyRole = userRole === "faculty";
    const actionBtnsHtml = isDone
      ? `<button type="button" disabled class="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed inline-flex items-center gap-1">
            <i data-lucide="lock" class="w-3 h-3"></i> Locked
          </button>`
      : isUnselectedRole
        ? `<button type="button" onclick="openRoleSelectModal('Select your role before adding exam entries or duties.')" class="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200 transition-colors inline-flex items-center gap-1">
            <i data-lucide="user-check" class="w-3 h-3"></i> Select role to add
          </button>`
        : isFacultyRole
          ? isPdfImportedDuty(facultyDuty)
            ? ""
            : `<button onclick="openFacultyDutyModal('${d.id}')" class="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors">
                  ${facultyDuty ? "Edit Duty" : "+ Faculty Duty"}
                </button>`
          : `<button onclick="openStudentExamModal('${d.id}')" class="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 transition-colors">
              + Student Exam
            </button>`;

    const item = document.createElement("div");
    item.className = `p-3 rounded-xl border text-xs ${isDone ? "bg-emerald-50 border-emerald-300 opacity-75" : "bg-white border-slate-200"}`;
    item.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <span class="font-medium text-slate-800">Day ${d.dayNo}: ${d.display}</span>
          <span class="px-2 py-0.5 rounded-md border text-[10px] ${isDone ? "bg-emerald-100 text-emerald-800 border-emerald-300 font-medium" : urgencyClass}">${urgencyBadge}</span>
        </div>
        <div class="flex items-center gap-1.5">
          ${actionBtnsHtml}
        </div>
      </div>
      ${isUnselectedRole ? studentHtml + facultyHtml : isFacultyRole ? facultyHtml : studentHtml}
    `;
    containerEl.appendChild(item);
  });
}

function getCombinedEvaluations() {
  const combined = userEvaluations.map((ev) => ({
    ...ev,
    source: "eval",
  }));

  const allExamDays = [...MIDTERM_DAYS, ...FINAL_DAYS];
  allExamDays.forEach((d) => {
    if (!hasSelectedRole() || userRole === "student") {
      const studentEntries = studentExamEntries[d.id] || [];
      studentEntries.forEach((entry) => {
        combined.push({
          id: entry.id,
          dayId: d.id,
          dateStr: d.dateStr,
          code: entry.course,
          title: d.display,
          type: "Exam/Duty",
          subType: "Student Exam",
          desc: `Time Slot: ${entry.slot}`,
          source: "student-exam",
        });
      });
    }
    if (!hasSelectedRole() || userRole === "faculty") {
      const duty = facultyExamDuties[d.id];
      if (duty) {
        combined.push({
          id: "fd-" + d.id,
          dayId: d.id,
          dateStr: d.dateStr,
          code: "Faculty Duty",
          title: d.display,
          type: "Exam/Duty",
          subType: "Faculty Duty",
          desc: `${duty.count} ${duty.count === 1 ? "duty" : "duties"} — ${duty.slots.join(", ")}`,
          source: "faculty-duty",
          fromPdf: isPdfImportedDuty(duty),
        });
      }
    }
  });

  return combined;
}

function createEvaluationItem(ev, today) {
  const isPast = isDatePassed(ev.dateStr);
  const targetDate = new Date(ev.dateStr);
  targetDate.setHours(0, 0, 0, 0);
  const diffTime = targetDate - today;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  let urgencyBadge = "";
  let urgencyClass = "";

  if (isPast) {
    urgencyClass =
      "bg-rose-100 text-rose-800 border-rose-300 font-extrabold";
    urgencyBadge = "Expired / Completed";
  } else if (diffDays === 0) {
    urgencyClass =
      "bg-rose-100 text-rose-800 border-rose-300 animate-pulse font-extrabold";
    urgencyBadge = "Due Today!";
  } else if (diffDays < 7) {
    urgencyClass = "bg-rose-100 text-rose-800 border-rose-300 font-bold";
    urgencyBadge = `${diffDays} Days Left (Urgent)`;
  } else if (diffDays <= 14) {
    urgencyClass = "bg-amber-100 text-amber-800 border-amber-300 font-bold";
    urgencyBadge = `${diffDays} Days Left (Prepare)`;
  } else {
    urgencyClass =
      "bg-emerald-100 text-emerald-800 border-emerald-300 font-bold";
    urgencyBadge = `${diffDays} Days Left (Plan)`;
  }

  let typeBadge = "bg-rose-50 text-rose-700 border-rose-200";
  let iconName = "file-text";
  let iconBg =
    "bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/30";

  if (ev.type === "Presentation") {
    typeBadge = "bg-indigo-50 text-indigo-700 border-indigo-200";
    iconName = "presentation";
    iconBg =
      "bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm shadow-indigo-500/30";
  } else if (ev.type === "Assignment Deadline") {
    typeBadge = "bg-cyan-50 text-cyan-700 border-cyan-200";
    iconName = "clipboard";
    iconBg =
      "bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-sm shadow-cyan-500/30";
  } else if (ev.type === "Update") {
    typeBadge = "bg-amber-50 text-amber-700 border-amber-200";
    iconName = "alert-circle";
    iconBg =
      "bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm shadow-amber-500/30";
  } else if (ev.type === "Exam/Duty") {
    if (ev.source === "faculty-duty") {
      typeBadge = "bg-amber-50 text-amber-800 border-amber-200";
      iconName = "briefcase";
      iconBg = "bg-amber-600 text-white";
    } else {
      typeBadge = "bg-violet-50 text-violet-700 border-violet-200";
      iconName = "graduation-cap";
      iconBg = "bg-violet-600 text-white";
    }
  }

  const item = document.createElement("div");
  item.className = `p-4 rounded-2xl border-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 select-none ${isPast
    ? "bg-rose-50/40 border-rose-200 opacity-80"
    : "bg-white border-slate-200 hover:border-brand-300 shadow-sm"
    }`;

  item.innerHTML = `
    <div class="flex items-start gap-3.5">
      <div class="p-2.5 rounded-xl ${isPast ? "bg-rose-600 text-white" : iconBg} shrink-0 mt-0.5 sm:mt-0">
        <i data-lucide="${iconName}" class="w-5 h-5"></i>
      </div>
      <div>
        <div class="flex flex-wrap items-center gap-2 mb-1">
          <span class="text-xs font-extrabold ${isPast ? "text-rose-950" : "text-slate-900"}">${ev.title || ev.code}</span>
          ${ev.title && ev.code ? `<span class="text-xs text-slate-500 font-medium">(${ev.code})</span>` : ""}
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md border ${typeBadge}">${ev.subType || ev.type}</span>
        </div>
        <h3 class="text-sm font-bold ${isPast ? "text-slate-700 line-through" : "text-slate-900"}">${ev.desc}</h3>
        <p class="text-xs text-slate-500 mt-0.5">Upcoming Date: <strong>${ev.dateStr}</strong></p>
      </div>
    </div>

    <div class="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
      <span class="px-2.5 py-1 rounded-xl border text-xs ${urgencyClass}">
        ${urgencyBadge}
      </span>

      <div class="flex items-center gap-2">
        ${isPast
      ? `<button disabled class="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed">
                Completed
               </button>`
      : ev.source === "student-exam"
        ? `<button onclick="removeStudentExam('${ev.dayId}', '${ev.id}')" class="px-3 py-1.5 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors">
                Remove
               </button>`
        : ev.source === "faculty-duty"
          ? ev.fromPdf
            ? ""
            : `<button onclick="openFacultyDutyModal('${ev.dayId}')" class="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors">
                    Edit Duty
                   </button>`
          : `<button onclick="openEditEvalModal('${ev.id}', event)" class="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors">
                Edit / Delete
               </button>`
    }
      </div>
    </div>
  `;

  return item;
}

function renderEvaluations() {
  const container = document.getElementById("evaluations-list");
  const midContainer = document.getElementById("midterm-exam-list");
  const finalContainer = document.getElementById("final-exam-list");

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  renderExamDaysList(midContainer, MIDTERM_DAYS, today);
  renderExamDaysList(finalContainer, FINAL_DAYS, today);

  if (!container) return;
  container.innerHTML = "";

  const allEvaluations = getCombinedEvaluations();
  let filtered = [...allEvaluations];

  if (currentEvalFilter !== "ALL") {
    filtered = filtered.filter((e) => e.type === currentEvalFilter);
  }

  if (currentEvalStatusFilter === "UPCOMING") {
    filtered = filtered.filter((e) => !isDatePassed(e.dateStr));
  } else if (currentEvalStatusFilter === "COMPLETED") {
    filtered = filtered.filter((e) => isDatePassed(e.dateStr));
  }

  if (currentEvalUrgencyFilter !== "ALL") {
    filtered = filtered.filter((e) => {
      const targetDate = new Date(e.dateStr);
      targetDate.setHours(0, 0, 0, 0);
      const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));

      if (currentEvalUrgencyFilter === "URGENT")
        return diffDays >= 0 && diffDays < 7;
      if (currentEvalUrgencyFilter === "PREPARE")
        return diffDays >= 7 && diffDays <= 14;
      if (currentEvalUrgencyFilter === "PLAN") return diffDays > 14;
      return true;
    });
  }

  const upcomingCount = allEvaluations.filter(
    (e) => !isDatePassed(e.dateStr),
  ).length;
  const navBadge = document.getElementById("nav-eval-badge");
  if (navBadge) {
    if (upcomingCount > 0) {
      navBadge.innerText = upcomingCount;
      navBadge.classList.remove("hidden");
    } else {
      navBadge.classList.add("hidden");
    }
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="bg-white p-8 text-center rounded-2xl border border-slate-200 shadow-sm">
        <div class="w-10 h-10 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mx-auto mb-2">
          <i data-lucide="pen-tool" class="w-5 h-5"></i>
        </div>
        <h3 class="text-xs font-bold text-slate-800">No Assessments Match Filters</h3>
        <p class="text-[11px] text-slate-500 max-w-sm mx-auto mt-0.5">
          Click <strong>+ Assessment</strong> on any calendar tile to schedule custom class tests, presentations, or lab tasks.
        </p>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  const sorted = [...filtered].sort(
    (a, b) => new Date(a.dateStr) - new Date(b.dateStr),
  );
  const upcomingItems = sorted.filter((ev) => !isDatePassed(ev.dateStr));
  const pastItems = sorted.filter((ev) => isDatePassed(ev.dateStr));

  upcomingItems.forEach((ev) => {
    container.appendChild(createEvaluationItem(ev, today));
  });

  if (pastItems.length > 0) {
    const startExpanded = currentEvalStatusFilter === "COMPLETED";
    const pastWrapper = document.createElement("div");
    pastWrapper.className = "glass-card rounded-2xl overflow-hidden mt-3";

    pastWrapper.innerHTML = `
      <button
        type="button"
        onclick="toggleSection('past-evaluations-section')"
        class="w-full px-4 py-3 cursor-pointer bg-[#f4f4f5] text-[#525252] flex items-center justify-between font-medium text-xs hover:bg-[#e4e4e7] hover:text-[#171717] transition-colors duration-150"
      >
        <div class="flex items-center gap-2">
          <i data-lucide="check-circle-2" class="w-4 h-4 text-[#737373]"></i>
          <span>Completed / expired assessments</span>
          <span class="font-mono tabular-nums text-[11px] bg-[#ffffff] text-[#525252] border border-[#171717]/[0.08] px-2 py-0.5 rounded-md">${pastItems.length}</span>
        </div>
        <i
          id="past-evaluations-section-arrow"
          data-lucide="chevron-down"
          class="w-4 h-4 transform transition-transform text-[#737373] ${startExpanded ? "rotate-180" : ""}"
        ></i>
      </button>
      <div
        id="past-evaluations-section"
        class="p-4 space-y-2 border-t border-[#171717]/[0.08] bg-[#fafafa] ${startExpanded ? "" : "hidden"}"
      ></div>
    `;

    container.appendChild(pastWrapper);
    const pastList = pastWrapper.querySelector("#past-evaluations-section");
    pastItems.forEach((ev) => {
      pastList.appendChild(createEvaluationItem(ev, today));
    });
  }

  lucide.createIcons();
}

function filterEvents(category) {
  currentEventFilter = category;

  document.querySelectorAll(".evt-f-btn").forEach((btn) => {
    btn.className =
      "evt-f-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all bg-white text-slate-600 border-slate-200 hover:bg-slate-50";
  });

  const activeBtn = document.getElementById(`evt-filter-${category}`);
  if (activeBtn) {
    activeBtn.className =
      "evt-f-btn px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all bg-slate-900 text-white border-slate-900 shadow-sm";
  }

  renderEvents();
  if (currentPage === "events") {
    scrollToFirstPendingEvent();
  }
}

function scrollToFirstPendingEvent() {
  const targetEl = document.getElementById("first-pending-event-item");
  if (!targetEl) return;

  setTimeout(() => {
    const headerEl = document.querySelector("header");
    const filterBarEl = document.getElementById("events-filter-bar");
    const headerHeight = headerEl ? headerEl.getBoundingClientRect().height : 64;
    const filterHeight = filterBarEl
      ? filterBarEl.getBoundingClientRect().height
      : 0;
    const stickyOffset = headerHeight + filterHeight + 16;

    const elementPosition = targetEl.getBoundingClientRect().top;
    const offsetPosition = elementPosition + window.pageYOffset - stickyOffset;

    window.scrollTo({
      top: Math.max(0, offsetPosition),
      behavior: "smooth",
    });
  }, 60);
}

function renderEvents() {
  const container = document.getElementById("events-container");
  const bannerContainer = document.getElementById("events-banner-container");
  if (!container) return;
  container.innerHTML = "";
  if (bannerContainer) bannerContainer.innerHTML = "";

  if (isParsingAcademicCalendar) {
    container.innerHTML = Array.from({ length: 5 })
      .map(
        () => `
        <div class="p-4 rounded-2xl border border-[#171717]/[0.08] bg-white flex items-center justify-between gap-4">
          <div class="flex items-center gap-3.5 flex-1">
            <div class="skeleton-block w-10 h-10 rounded-xl shrink-0"></div>
            <div class="space-y-2 flex-1">
              <div class="skeleton-block w-40 h-3.5"></div>
              <div class="skeleton-block w-56 h-4"></div>
            </div>
          </div>
          <div class="skeleton-block w-24 h-7 rounded-xl shrink-0"></div>
        </div>`,
      )
      .join("");
    return;
  }

  if (ACADEMIC_EVENTS.length === 0) {
    container.innerHTML = `
      <div class="glass-card p-8 text-center rounded-2xl space-y-3">
        <div class="w-10 h-10 rounded-xl bg-[#f0f9ff] text-[#0284c7] flex items-center justify-center mx-auto">
          <i data-lucide="calendar-days" class="w-5 h-5"></i>
        </div>
        <h3 class="text-xs font-semibold text-[#171717]">No Academic Events Loaded</h3>
        <p class="text-[11px] text-[#737373] max-w-sm mx-auto">
          Academic events will appear once the hosted Academic Calendar PDF is loaded.
        </p>
      </div>`;
    const navEvtBadge = document.getElementById("nav-events-badge");
    if (navEvtBadge) navEvtBadge.classList.add("hidden");
    lucide.createIcons();
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // 1. Calculate urgent events (< 3 days left, not completed, and EXCLUDING holidays)
  const urgentEvents = ACADEMIC_EVENTS.filter((evt) => {
    // Exclude holidays from urgent notifications
    if (evt.category === "HOLIDAY") return false;

    let startDateStr = evt.dateStr;
    let endDateStr = evt.dateStr;

    if (evt.dateDisplay && evt.dateDisplay.includes("–")) {
      const parts = evt.dateDisplay.split("–").map((s) => s.trim());
      const parsedEnd = new Date(parts[1]);
      if (!isNaN(parsedEnd)) {
        endDateStr = parsedEnd.toISOString().split("T")[0];
      }
    }

    const isPast = isDatePassed(endDateStr);
    const isDone = completedEvents.has(evt.id) || isPast;

    if (isDone) return false;

    const targetDate = new Date(startDateStr);
    targetDate.setHours(0, 0, 0, 0);
    const diffTime = targetDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    return diffDays >= 0 && diffDays < 3;
  });

  // Update navigation badge for Important Events tab
  const navEvtBadge = document.getElementById("nav-events-badge");
  if (navEvtBadge) {
    if (urgentEvents.length > 0) {
      navEvtBadge.innerText = urgentEvents.length;
      navEvtBadge.classList.remove("hidden");
    } else {
      navEvtBadge.classList.add("hidden");
    }
  }

  // 2. Render Urgent Notification Banner if non-holiday urgent events exist
  if (bannerContainer && urgentEvents.length > 0) {
    const banner = document.createElement("div");
    banner.className =
      "bg-slate-900/95 text-slate-100 p-4 sm:p-5 rounded-3xl shadow-xl shadow-rose-950/20 border border-rose-900/40 backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3";

    const eventNames = urgentEvents
      .map((e) => {
        const targetDate = new Date(e.dateStr);
        targetDate.setHours(0, 0, 0, 0);
        const diffDays = Math.ceil(
          (targetDate - today) / (1000 * 60 * 60 * 24),
        );
        const label = diffDays === 0 ? "Today" : `${diffDays} Day(s) Left`;
        return `<strong class="text-rose-100 font-bold">${e.title}</strong> (${label})`;
      })
      .join(", ");

    banner.innerHTML = `
      <div class="flex items-center gap-3.5">
        <div class="p-2.5 bg-rose-500/15 text-rose-400 border border-rose-500/30 rounded-2xl shrink-0">
          <i data-lucide="bell-ring" class="w-5 h-5"></i>
        </div>
        <div>
          <h4 class="text-xs font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
            Urgent Academic Warning
          </h4>
          <p class="text-xs sm:text-sm font-medium text-slate-300 mt-0.5 leading-snug">
            Upcoming Event Alert: ${eventNames}
          </p>
        </div>
      </div>
      <span class="px-3 py-1 bg-rose-950/80 text-rose-300 text-[10px] font-bold uppercase tracking-wider rounded-xl border border-rose-800/60 shrink-0">
        Action Required
      </span>
    `;

    bannerContainer.appendChild(banner);
  }

  // 3. Filter list based on selected category pill
  const filtered = ACADEMIC_EVENTS.filter((evt) => {
    if (currentEventFilter === "ALL") return true;
    return evt.category === currentEventFilter;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="bg-white p-8 text-center rounded-2xl border border-slate-200 shadow-sm">
        <div class="w-10 h-10 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center mx-auto mb-2">
          <i data-lucide="calendar-off" class="w-5 h-5"></i>
        </div>
        <h3 class="text-xs font-bold text-slate-800">No Events Found</h3>
        <p class="text-[11px] text-slate-500 max-w-sm mx-auto mt-0.5">
          No scheduled events match the selected category filter.
        </p>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  // 4. Render Event Cards
  let firstPendingAssigned = false;
  filtered.forEach((evt) => {
    let startDateStr = evt.dateStr;
    let endDateStr = evt.dateStr;

    if (evt.dateDisplay && evt.dateDisplay.includes("–")) {
      const parts = evt.dateDisplay.split("–").map((s) => s.trim());
      const parsedEnd = new Date(parts[1]);
      if (!isNaN(parsedEnd)) {
        endDateStr = parsedEnd.toISOString().split("T")[0];
      }
    }

    const isPast = isDatePassed(endDateStr);
    if (isPast) {
      completedEvents.add(evt.id);
    }
    const isDone = completedEvents.has(evt.id) || isPast;

    const targetDate = new Date(startDateStr);
    targetDate.setHours(0, 0, 0, 0);
    const diffTime = targetDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    let timerBadgeHtml = "";
    if (isDone || isPast) {
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
          Completed
        </span>
      `;
    } else if (diffDays < 0) {
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-bold bg-rose-600 text-white border border-rose-700 inline-flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
          Ongoing
        </span>
      `;
    } else if (diffDays === 0) {
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-extrabold bg-rose-100 text-rose-800 border border-rose-300 animate-pulse">
          Event Today!
        </span>
      `;
    } else if (diffDays < 3 && evt.category !== "HOLIDAY") {
      // Highlighted notification style for < 3 days left (excluding holidays)
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-black bg-rose-500 text-white shadow-md shadow-rose-500/30 border border-rose-600 animate-bounce">
          ${diffDays} Day${diffDays > 1 ? "s" : ""} Left
        </span>
      `;
    } else if (diffDays < 7) {
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
          ${diffDays} Days Left
        </span>
      `;
    } else if (diffDays <= 14) {
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
          ${diffDays} Days Left
        </span>
      `;
    } else {
      timerBadgeHtml = `
        <span class="px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
          ${diffDays} Days Left
        </span>
      `;
    }

    let catBadge = "bg-slate-100 text-slate-700 border-slate-200";
    let iconName = "calendar";
    let iconBg =
      "bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm shadow-indigo-500/30";

    if (evt.category === "EXAM") {
      catBadge = "bg-rose-100 text-rose-800 border-rose-200";
      iconName = "file-text";
      iconBg =
        "bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/30";
    } else if (evt.category === "PAYMENT") {
      catBadge = "bg-emerald-100 text-emerald-800 border-emerald-200";
      iconName = "credit-card";
      iconBg =
        "bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/30";
    } else if (evt.category === "HOLIDAY") {
      catBadge = "bg-amber-100 text-amber-800 border-amber-200";
      iconName = "sun";
      iconBg =
        "bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm shadow-amber-500/30";
    } else if (evt.category === "ACADEMIC") {
      catBadge = "bg-indigo-100 text-indigo-800 border-indigo-200";
      iconName = "clock";
      iconBg =
        "bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/30";
    }

    const isUrgentNonHoliday =
      diffDays < 3 && !isDone && evt.category !== "HOLIDAY";

    const item = document.createElement("div");
    if (!isDone && !firstPendingAssigned) {
      item.id = "first-pending-event-item";
      firstPendingAssigned = true;
    }
    item.className = `p-4 rounded-2xl border-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 select-none ${isDone
      ? "bg-emerald-50/80 border-emerald-400 opacity-80"
      : isUrgentNonHoliday
        ? "bg-rose-50/60 border-rose-300 shadow-md shadow-rose-500/10"
        : "bg-white border-slate-200 hover:border-brand-300 shadow-sm"
      }`;

    item.innerHTML = `
      <div class="flex items-start gap-3.5">
        <div class="p-2.5 rounded-xl ${isDone ? "bg-emerald-600 text-white" : iconBg
      } shrink-0 mt-0.5 sm:mt-0">
          <i data-lucide="${isDone ? "check-circle-2" : iconName
      }" class="w-5 h-5"></i>
        </div>
        <div>
          <div class="flex flex-wrap items-center gap-2 mb-1">
            <span class="text-xs font-extrabold ${isDone ? "text-emerald-950" : "text-slate-900"
      }">${evt.dateDisplay} (${evt.dayName})</span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-md border ${catBadge}">${evt.category
      }</span>
          </div>
          <h3 class="text-sm font-bold ${isDone
        ? "text-emerald-900 line-through opacity-75"
        : "text-slate-900"
      }">${evt.title}</h3>
          <p class="text-xs ${isDone ? "text-emerald-700" : "text-slate-500"
      } mt-0.5">${evt.note}</p>
        </div>
      </div>

      <div class="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
        ${timerBadgeHtml}
      </div>
    `;

    container.appendChild(item);
  });

  lucide.createIcons();
}

// Calculate dynamic 1-24 class sequence number for paired tracks (SAT/TUE or SUN/WED)
function getPairedClassNo(item) {
  const pairedClasses = ALL_CLASSES.filter(
    (c) => c.pairedTrack === item.pairedTrack,
  );
  return pairedClasses.findIndex((c) => c.id === item.id) + 1;
}

function openResetModal() {
  const modal = document.getElementById("reset-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeResetModal() {
  const modal = document.getElementById("reset-modal");
  if (modal) modal.classList.add("hidden");
}

function confirmReset() {
  completedClasses.clear();
  completedEvents.clear();
  completedExams.clear();
  userEvaluations = [];
  makeupMeetingLinks = {};
  studentExamEntries = {};
  facultyExamDuties = {};
  facultyRoutineEntries = [];
  studentRoutineEntries = [];
  saveState();
  renderCalendar();
  if (typeof renderRoutineReviewList === "function") {
    renderRoutineReviewList();
  }
  renderDashboard();
  renderEvaluations();
  renderEvents();
  closeResetModal();
}

function syncPastClassesAndEvents() {
  ALL_CLASSES.forEach((c) => {
    if (isDatePassed(c.dateStr)) {
      completedClasses.add(c.id);
    }
  });

  [...MIDTERM_DAYS, ...FINAL_DAYS].forEach((d) => {
    if (isDatePassed(d.dateStr)) {
      completedExams.add(d.id);
    }
  });

  ACADEMIC_EVENTS.forEach((evt) => {
    let targetDateStr = evt.dateStr;
    // Handle multi-day event date ranges (e.g., "2026-12-05" vs range end date)
    if (evt.dateDisplay && evt.dateDisplay.includes("–")) {
      const parts = evt.dateDisplay.split("–").map((s) => s.trim());
      const endPart = parts[1]; // e.g. "Dec 12, 2026"
      const parsedEnd = new Date(endPart);
      if (!isNaN(parsedEnd)) {
        targetDateStr = parsedEnd.toISOString().split("T")[0];
      }
    }

    if (targetDateStr && isDatePassed(targetDateStr)) {
      completedEvents.add(evt.id);
    }
  });

  saveState();
}

// Initialize App
window.addEventListener(
  "DOMContentLoaded",
  async () => {
    await initSyncCode();
    loadState();
    if (
      ALL_CLASSES.length === 0 ||
      calendarMeta.sourceFileName !== ACADEMIC_CALENDAR_PDF_URL
    ) {
      await loadHostedAcademicCalendarPdf();
    } else {
      syncPastClassesAndEvents();
      updateHeaderAndBanners();
      renderCalendar();
      renderDashboard();
      renderEvaluations();
      applyDefaultExamSectionState();
      renderEvents();
    }
    updateNavigation();
    syncRoleUi();
    if (typeof renderRoutineReviewList === "function") {
      renderRoutineReviewList();
    }
    setupFirebaseSync();
    initPwaAndMobileHooks();
    startLiveCutoffWatcher();
    if (currentPage === "calendar") {
      scrollToCurrentDay();
    }
    const isAdminMode = new URLSearchParams(window.location.search).get("admin") === "1";
    if (isAdminMode) {
      const desktopActions = document.querySelector("header .hidden.lg\\:flex.items-center.gap-2");
      if (desktopActions && !document.getElementById("host-pdf-upload-input")) {
        const input = document.createElement("input");
        input.type = "file";
        input.id = "host-pdf-upload-input";
        input.accept = ".pdf,application/pdf";
        input.className = "hidden";
        input.onchange = () => handleHostCalendarPdfUpload(input);
        document.body.appendChild(input);

        const label = document.createElement("label");
        label.htmlFor = "host-pdf-upload-input";
        label.className =
          "cursor-pointer flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0284c7] hover:bg-[#0369a1] rounded-lg transition-colors duration-150";
        label.innerHTML = `<i data-lucide="file-up" class="w-4 h-4"></i><span>Host PDF</span>`;
        desktopActions.prepend(label);
      }
    }
    lucide.createIcons();
  },
);

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toLocalDateStr(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function deriveTrimesterCode(season, yearStr) {
  const yy = String(yearStr).slice(-2);
  const s = (season || "").toLowerCase();
  const num = s.startsWith("sp") ? "1" : s.startsWith("su") ? "2" : "3";
  return `${yy}${num}`;
}

function normalizeCalendarOcrText(raw) {
  return raw
    .replace(/\r/g, "")
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(\d)/gi, "$1 $2")
    .replace(/\b(\d)[lI]\b/g, "$11")
    .replace(/\b([123])[lI]\b/g, "$11")
    .replace(/(\d{1,2})\.(\d{4})\b/g, "$1, $2")
    .replace(/(\d{1,2}),(\d{4})\b/g, "$1, $2")
    .replace(/\bJan2l\b/gi, "Jan 21")
    .replace(/\bDec\s*3l\b/gi, "Dec 31");
}

function parseMonthAbbr(name) {
  const map = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  return map[(name || "").toLowerCase().slice(0, 3)] ?? null;
}

function categorizeAcademicEvent(title) {
  if (/holiday/i.test(title)) return "HOLIDAY";
  if (/mid-?term\s*exam|final\s*exam/i.test(title)) return "EXAM";
  if (/installment|tuition|payment/i.test(title)) return "PAYMENT";
  return "ACADEMIC";
}

async function extractLinesFromAcademicPdf(file, onProgress) {
  if (typeof pdfjsLib === "undefined") {
    throw new Error("PDF.js library failed to load.");
  }
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;

  let allLines = [];
  let fullText = "";

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const lines = groupPdfItemsIntoLines(tc.items);
    const pageLines = lines.map((l) => l.items.map((i) => i.str).join(" "));
    allLines.push(...pageLines);
    fullText += pageLines.join("\n") + "\n";
  }

  const dateLineMatches = allLines.filter((l) =>
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*\d/i.test(l.trim()),
  );

  // Fallback to Tesseract.js OCR if the PDF has no usable text layer (pure scan)
  if ((fullText.trim().length < 150 || dateLineMatches.length < 5) && typeof Tesseract !== "undefined") {
    allLines = [];
    fullText = "";
    for (let p = 1; p <= pdf.numPages; p++) {
      if (onProgress) onProgress(`Running OCR on page ${p} of ${pdf.numPages}...`);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport }).promise;
      const result = await Tesseract.recognize(canvas, "eng");
      const ocrLines = (result.data.text || "").split("\n").map((s) => s.trim()).filter(Boolean);
      allLines.push(...ocrLines);
      fullText += result.data.text + "\n";
    }
  }

  return { lines: allLines, fullText };
}

function buildScheduleFromAcademicLines(lines, fullText, fileName) {
  const normalizedFull = normalizeCalendarOcrText(fullText);
  const termMatch = normalizedFull.match(
    /(Fall|Spring|Summer)\s+(20\d{2})\s+Trimester/i,
  );
  const termName = termMatch
    ? `${termMatch[1][0].toUpperCase()}${termMatch[1].slice(1).toLowerCase()} ${termMatch[2]}`
    : "Academic Term";
  const trimesterCode = termMatch
    ? deriveTrimesterCode(termMatch[1], termMatch[2])
    : "";

  const nextMatch = normalizedFull.match(
    /Classes\s+of\s+(Fall|Spring|Summer)\s+(20\d{2})\s+Trimester\s+will\s+Begin[:\s]+([A-Za-z]+\s+\d{1,2},?\s*\d{4}(?:\s*\([A-Za-z]+\))?)/i,
  );
  const nextTrimesterText = nextMatch
    ? `Next: ${nextMatch[1]} ${nextMatch[2]} (${deriveTrimesterCode(nextMatch[1], nextMatch[2])}) · ${nextMatch[3].replace(/\s+/g, " ").trim()}`
    : "";

  // Parse raw date-prefixed rows
  const rawRows = [];
  const rangeCrossMonthRe =
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\s*[-–]\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s*(\d{4})\b(.*)$/i;
  const rangeSameMonthRe =
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\s*[-–]\s*(\d{1,2}),?\s*(\d{4})\b(.*)$/i;
  const singleDateRe =
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s*(\d{4})\b(.*)$/i;

  let currentRow = null;
  for (const rawLine of lines) {
    const line = normalizeCalendarOcrText(rawLine).trim();
    if (!line) continue;
    if (/^(\*+|NOTE:|Revised\s+\d|Classes\s+of\s+|Admission\s+Test|Transportation|UIU\s+will\s+remain)/i.test(line)) {
      if (currentRow) {
        rawRows.push(currentRow);
        currentRow = null;
      }
      continue;
    }

    let m;
    if ((m = line.match(rangeCrossMonthRe))) {
      if (currentRow) rawRows.push(currentRow);
      currentRow = {
        startMonth: parseMonthAbbr(m[1]),
        startDay: parseInt(m[2], 10),
        endMonth: parseMonthAbbr(m[3]),
        endDay: parseInt(m[4], 10),
        year: parseInt(m[5], 10),
        rest: m[6].trim(),
      };
    } else if ((m = line.match(rangeSameMonthRe))) {
      if (currentRow) rawRows.push(currentRow);
      currentRow = {
        startMonth: parseMonthAbbr(m[1]),
        startDay: parseInt(m[2], 10),
        endMonth: parseMonthAbbr(m[1]),
        endDay: parseInt(m[3], 10),
        year: parseInt(m[4], 10),
        rest: m[5].trim(),
      };
    } else if ((m = line.match(singleDateRe))) {
      if (currentRow) rawRows.push(currentRow);
      const mo = parseMonthAbbr(m[1]);
      const dy = parseInt(m[2], 10);
      currentRow = {
        startMonth: mo,
        startDay: dy,
        endMonth: mo,
        endDay: dy,
        year: parseInt(m[3], 10),
        rest: m[4].trim(),
      };
    } else if (currentRow && !/^(Sat|Sun|Mon|Tue|Wed|Thu|Fri)\b/i.test(line) === false) {
      currentRow.rest += " " + line;
    } else if (currentRow && !/United International|Revised Academic|Undergraduate Programs|BBA,/i.test(line)) {
      currentRow.rest += " " + line;
    }
  }
  if (currentRow) rawRows.push(currentRow);

  // Determine chronological base year to fix printed/OCR year typos (e.g. Dec 25.2027 inside Fall 2026)
  const baseYear = termMatch
    ? parseInt(termMatch[2], 10)
    : rawRows[0]
      ? rawRows[0].year
      : new Date().getFullYear();
  const baseStartMonth = rawRows[0] ? rawRows[0].startMonth : 0;

  const resolveYear = (monthIdx) =>
    monthIdx < baseStartMonth ? baseYear + 1 : baseYear;

  const events = [];
  const onlineMakeups = [];
  const holidayDates = new Set();
  const blockedRanges = [];
  let classesBeginDateStr = null;
  let midRange = null;
  let finalRange = null;

  rawRows.forEach((row, idx) => {
    const startYear = resolveYear(row.startMonth);
    const endYear =
      row.endMonth < row.startMonth ? startYear + 1 : resolveYear(row.endMonth);
    const startDt = new Date(startYear, row.startMonth, row.startDay);
    const endDt = new Date(endYear, row.endMonth, row.endDay);
    const startDateStr = toLocalDateStr(startDt);
    const endDateStr = toLocalDateStr(endDt);

    // Extract optional leading day-name token (e.g. "Tue", "Sat - Sat", "Thu - Sun")
    let dayName = startDt.toLocaleDateString("en-US", { weekday: "short" });
    let desc = row.rest.trim();
    const dayPrefix = desc.match(
      /^((?:Sat|Sun|Mon|Tue|Wed|Thu|Fri)(?:\s*[-–]\s*(?:Sat|Sun|Mon|Tue|Wed|Thu|Fri))?)\b\s*(.*)$/i,
    );
    if (dayPrefix) {
      dayName = dayPrefix[1].replace(/\s*[-–]\s*/, " - ");
      desc = dayPrefix[2].trim();
    }
    if (!desc) return;

    const makeupMatch = desc.match(
      /Regular\s+(Saturday|Sunday|Tuesday|Wednesday)\s+Class\s*\(?online\)?/i,
    );
    if (makeupMatch) {
      const trackMap = {
        saturday: "SAT",
        sunday: "SUN",
        tuesday: "TUE",
        wednesday: "WED",
      };
      const track = trackMap[makeupMatch[1].toLowerCase()];
      if (track) {
        onlineMakeups.push({ dateStr: startDateStr, track });
      }
      return;
    }

    const startLabel = startDt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const endLabel = endDt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const dateDisplay =
      startDateStr === endDateStr
        ? startLabel
        : `${startDt.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${endLabel}`;

    const category = categorizeAcademicEvent(desc);
    if (category === "HOLIDAY") {
      for (let d = new Date(startDt); d <= endDt; d.setDate(d.getDate() + 1)) {
        holidayDates.add(toLocalDateStr(d));
      }
    }
    if (/classes\s*begin/i.test(desc)) {
      classesBeginDateStr = startDateStr;
    }
    if (/mid-?term\s*exam/i.test(desc)) {
      midRange = { startDt, endDt, startDateStr, endDateStr };
      blockedRanges.push({ startDateStr, endDateStr });
    }
    if (/final\s*exam/i.test(desc)) {
      finalRange = { startDt, endDt, startDateStr, endDateStr };
      blockedRanges.push({ startDateStr, endDateStr });
    }
    if (/classes\s+will\s+remain\s+suspended/i.test(desc)) {
      blockedRanges.push({ startDateStr, endDateStr });
    }

    events.push({
      id: `evt-${idx + 1}`,
      dateStr: startDateStr,
      dateDisplay,
      dayName,
      category,
      title: desc,
      note: category === "HOLIDAY" ? "University closed" : desc,
    });
  });

  const buildExamDays = (range, prefix) => {
    if (!range) return [];
    const totalDays =
      Math.round((range.endDt - range.startDt) / (1000 * 60 * 60 * 24)) + 1;
    const days = [];
    let dayNo = 1;
    for (
      let d = new Date(range.startDt);
      d <= range.endDt;
      d.setDate(d.getDate() + 1)
    ) {
      if (totalDays > 7 && d.getDay() === 5) continue;
      const dateStr = toLocalDateStr(d);
      const disp = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        weekday: "short",
      });
      days.push({
        id: `${prefix}-${dayNo}`,
        dateStr,
        display: disp,
        dayNo: dayNo++,
      });
    }
    return days;
  };

  const midDays = buildExamDays(midRange, "mid");
  const finDays = buildExamDays(finalRange, "fin");

  // Generate ALL_CLASSES dynamically from Classes Begin up to Final Exam start
  const generatedClasses = [];
  if (classesBeginDateStr) {
    const [sy, sm, sd] = classesBeginDateStr.split("-").map(Number);
    const startCursor = new Date(sy, sm - 1, sd);
    const endBoundaryStr = finalRange
      ? finalRange.startDateStr
      : events.length > 0
        ? events[events.length - 1].dateStr
        : classesBeginDateStr;
    const [ey, em, ed] = endBoundaryStr.split("-").map(Number);
    const endCursor = new Date(ey, em - 1, ed);

    const dayTrackMap = { 6: "SAT", 0: "SUN", 2: "TUE", 3: "WED" };
    const isBlocked = (ds) =>
      holidayDates.has(ds) ||
      blockedRanges.some((r) => ds >= r.startDateStr && ds <= r.endDateStr);

    for (
      let d = new Date(startCursor);
      d < endCursor;
      d.setDate(d.getDate() + 1)
    ) {
      const ds = toLocalDateStr(d);
      const track = dayTrackMap[d.getDay()];
      if (!track || isBlocked(ds)) continue;
      const monthAbbr = d
        .toLocaleDateString("en-US", { month: "short" })
        .toUpperCase();
      generatedClasses.push({
        id: `${monthAbbr.toLowerCase()}-${pad2(d.getDate())}`,
        dateStr: ds,
        month: monthAbbr,
        dayNum: d.getDate(),
        dayName: track,
        track,
        classNo: 0,
        isMakeup: false,
      });
    }
  }

  onlineMakeups.forEach((mk) => {
    const [y, m, da] = mk.dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, da);
    const monthAbbr = dt
      .toLocaleDateString("en-US", { month: "short" })
      .toUpperCase();
    const dayName = dt
      .toLocaleDateString("en-US", { weekday: "short" })
      .toUpperCase();
    generatedClasses.push({
      id: `${monthAbbr.toLowerCase()}-${pad2(dt.getDate())}`,
      dateStr: mk.dateStr,
      month: monthAbbr,
      dayNum: dt.getDate(),
      dayName,
      track: mk.track,
      classNo: 0,
      isMakeup: true,
      makeupFor: mk.track,
    });
  });

  generatedClasses.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  const trackCounters = { SAT: 0, SUN: 0, TUE: 0, WED: 0 };
  generatedClasses.forEach((c) => {
    trackCounters[c.track] = (trackCounters[c.track] || 0) + 1;
    c.classNo = trackCounters[c.track];
  });

  return {
    ALL_CLASSES: generatedClasses,
    MIDTERM_DAYS: midDays,
    FINAL_DAYS: finDays,
    ACADEMIC_EVENTS: events,
    calendarMeta: {
      termName,
      trimesterCode,
      nextTrimesterText,
      startDateStr: classesBeginDateStr || "",
      endDateStr: finDays.length > 0 ? finDays[finDays.length - 1].dateStr : "",
      sourceFileName: fileName || "",
    },
  };
}

async function loadHostedAcademicCalendarPdf() {
  if (!ACADEMIC_CALENDAR_PDF_URL) return;

  isParsingAcademicCalendar = true;
  const banner = document.getElementById("calendar-parsing-banner");
  const statusText = document.getElementById("calendar-parsing-status-text");
  if (banner) banner.classList.remove("hidden");
  if (statusText) {
    statusText.textContent = `Loading "${ACADEMIC_CALENDAR_PDF_URL}"...`;
  }

  // Immediately show skeleton placeholders while fetching & parsing
  renderCalendar();
  renderDashboard();
  renderEvents();
  lucide.createIcons();

  try {
    const resp = await fetch(encodeURI(ACADEMIC_CALENDAR_PDF_URL));
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} loading ${ACADEMIC_CALENDAR_PDF_URL}`);
    }
    const blob = await resp.blob();
    const pdfFileLike = {
      name: ACADEMIC_CALENDAR_PDF_URL,
      arrayBuffer: () => blob.arrayBuffer(),
    };

    const { lines, fullText } = await extractLinesFromAcademicPdf(
      pdfFileLike,
      (msg) => {
        if (statusText) statusText.textContent = msg;
      },
    );

    const parsed = buildScheduleFromAcademicLines(
      lines,
      fullText,
      ACADEMIC_CALENDAR_PDF_URL,
    );
    if (parsed.ACADEMIC_EVENTS.length === 0 && parsed.ALL_CLASSES.length === 0) {
      throw new Error("No academic calendar dates could be extracted.");
    }

    ALL_CLASSES = parsed.ALL_CLASSES;
    MIDTERM_DAYS = parsed.MIDTERM_DAYS;
    FINAL_DAYS = parsed.FINAL_DAYS;
    ACADEMIC_EVENTS = parsed.ACADEMIC_EVENTS;
    calendarMeta = parsed.calendarMeta;

    completedClasses.clear();
    completedEvents.clear();
    completedExams.clear();

    isParsingAcademicCalendar = false;
    if (banner) banner.classList.add("hidden");

    syncPastClassesAndEvents();
    updateHeaderAndBanners();
    saveState();
    renderCalendar();
    renderDashboard();
    renderEvaluations();
    applyDefaultExamSectionState();
    renderEvents();
    if (currentPage === "calendar") {
      scrollToCurrentDay();
    }
    initPwaAndMobileHooks();
    lucide.createIcons();
  } catch (err) {
    console.error("Failed loading hosted Academic Calendar PDF:", err);
    isParsingAcademicCalendar = false;
    if (banner) banner.classList.add("hidden");
    renderCalendar();
    renderDashboard();
    renderEvents();
  }
}

async function handleHostCalendarPdfUpload(input) {
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];

  isParsingAcademicCalendar = true;
  const banner = document.getElementById("calendar-parsing-banner");
  const statusText = document.getElementById("calendar-parsing-status-text");
  if (banner) banner.classList.remove("hidden");
  if (statusText) statusText.textContent = `Parsing "${file.name}"...`;

  renderCalendar();
  renderDashboard();
  renderEvents();
  lucide.createIcons();

  try {
    const { lines, fullText } = await extractLinesFromAcademicPdf(file, (msg) => {
      if (statusText) statusText.textContent = msg;
    });
    const parsed = buildScheduleFromAcademicLines(lines, fullText, file.name);
    if (parsed.ACADEMIC_EVENTS.length === 0 && parsed.ALL_CLASSES.length === 0) {
      throw new Error("No academic calendar dates could be extracted.");
    }

    ALL_CLASSES = parsed.ALL_CLASSES;
    MIDTERM_DAYS = parsed.MIDTERM_DAYS;
    FINAL_DAYS = parsed.FINAL_DAYS;
    ACADEMIC_EVENTS = parsed.ACADEMIC_EVENTS;
    calendarMeta = parsed.calendarMeta;

    completedClasses.clear();
    completedEvents.clear();
    completedExams.clear();

    isParsingAcademicCalendar = false;
    if (banner) banner.classList.add("hidden");

    syncPastClassesAndEvents();
    updateHeaderAndBanners();
    saveState();
    renderCalendar();
    renderDashboard();
    renderEvaluations();
    applyDefaultExamSectionState();
    renderEvents();
    if (currentPage === "calendar") scrollToCurrentDay();
    lucide.createIcons();
  } catch (err) {
    console.error("Failed parsing host Academic Calendar PDF:", err);
    isParsingAcademicCalendar = false;
    if (banner) banner.classList.add("hidden");
    renderCalendar();
    renderDashboard();
    renderEvents();
  } finally {
    input.value = "";
  }
}

function initPwaAndMobileHooks() {
  // Register Service Worker for PWA installability & offline cache on HTTP(S)
  if (
    "serviceWorker" in navigator &&
    (window.location.protocol === "https:" ||
      window.location.protocol === "http:") &&
    !window.Capacitor
  ) {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        initForegroundFcmHandler(reg);
      })
      .catch((err) => {
        console.warn("Service worker registration skipped:", err);
      });
  }

  updatePushNotificationUi();
  showOpenAppDailySummary();
  // Schedule native notifications when running inside Capacitor mobile wrapper
  scheduleCapacitorNotifications();
}

const PUSH_TOKEN_KEY = "uiu_fcm_push_token_v1";
const LOCAL_ALERTS_KEY = "uiu_local_alerts_enabled_v1";
const LOCAL_ALERTS_LAST_DAY_KEY = "uiu_local_alerts_last_day_v1";
const DAILY_SUMMARY_DISMISSED_KEY = "uiu_daily_summary_dismissed_v1";

function getDailySummaryItems() {
  if (ALL_CLASSES.length === 0 && ACADEMIC_EVENTS.length === 0) return [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = toLocalDateStr(today);
  const items = [];

  const isFacultyRole = userRole === "faculty";
  const isStudentRole = userRole === "student";

  // 1. Today's active class / online makeup
  ALL_CLASSES.forEach((cls) => {
    if (cls.dateStr === todayStr && !completedClasses.has(cls.id) && !isDatePassed(cls.dateStr)) {
      const routineCount = (getActiveRoutineEntries() || []).filter(
        (r) => r.day1 === cls.track || r.day2 === cls.track,
      ).length;
      const countSuffix = routineCount > 0 ? ` · ${routineCount} ${routineCount === 1 ? "class" : "classes"}` : "";
      items.push({
        label: cls.isMakeup
          ? isFacultyRole
            ? `Online Makeup (Teach): ${cls.track} #${cls.classNo}${countSuffix}`
            : isStudentRole
              ? `Online Makeup Class: ${cls.track} #${cls.classNo}${countSuffix}`
              : `Online Makeup: ${cls.track} #${cls.classNo}${countSuffix}`
          : isFacultyRole
            ? `Teaching Today: ${cls.track} #${cls.classNo}${countSuffix}`
            : `Class Today: ${cls.track} #${cls.classNo}${countSuffix}`,
        tone: cls.isMakeup ? "amber" : "violet",
        action: "switchPage('calendar'); scrollToCurrentDay();",
      });
    }
  });

  // 2. Ongoing exam window
  const checkExamWindow = (daysList, name, sectionId) => {
    if (!daysList || daysList.length === 0) return;
    const firstStr = daysList[0].dateStr;
    const lastStr = daysList[daysList.length - 1].dateStr;
    if (todayStr >= firstStr && !isDatePassed(lastStr)) {
      items.push({
        label: isFacultyRole
          ? `${name} Ongoing (Invigilation)`
          : isStudentRole
            ? `${name} Ongoing (Exam)`
            : `${name} Ongoing`,
        tone: "rose",
        action: `navigateToExamSection('${sectionId}')`,
      });
    }
  };
  checkExamWindow(MIDTERM_DAYS, "Mid-Term Exam", "midterm-section");
  checkExamWindow(FINAL_DAYS, "Final Exam", "final-section");

  // 3. Assessments / Duties due today or tomorrow
  getCombinedEvaluations().forEach((ev) => {
    if (!ev.dateStr || isDatePassed(ev.dateStr)) return;
    const [y, m, d] = ev.dateStr.split("-").map(Number);
    const diff = Math.round((new Date(y, m - 1, d) - today) / (1000 * 60 * 60 * 24));
    const title = ev.title || ev.code || "Assessment";
    if (diff === 0) {
      const prefix =
        ev.source === "faculty-duty"
          ? "Duty Today"
          : ev.source === "student-exam"
            ? "Exam Today"
            : isFacultyRole
              ? "Scheduled Today"
              : "Due Today";
      items.push({
        label: `${prefix}: ${title} (${ev.type})`,
        tone: "rose",
        action: "switchPage('assessments')",
      });
    } else if (diff === 1) {
      const prefix =
        ev.source === "faculty-duty"
          ? "Duty Tomorrow"
          : ev.source === "student-exam"
            ? "Exam Tomorrow"
            : "Tomorrow";
      items.push({
        label: `${prefix}: ${title} (${ev.type})`,
        tone: "amber",
        action: "switchPage('assessments')",
      });
    }
  });

  // 4. Urgent non-holiday academic events (< 3 days)
  ACADEMIC_EVENTS.forEach((evt) => {
    if (evt.category === "HOLIDAY" || completedEvents.has(evt.id)) return;
    const [y, m, d] = evt.dateStr.split("-").map(Number);
    const diff = Math.round((new Date(y, m - 1, d) - today) / (1000 * 60 * 60 * 24));
    if (diff >= 0 && diff < 3) {
      const when = diff === 0 ? "Today" : `in ${diff}d`;
      items.push({
        label: `${evt.title} (${when})`,
        tone: "sky",
        action: "switchPage('events')",
      });
    }
  });

  return items;
}

function syncDailySummaryVisibility() {
  const toast = document.getElementById("daily-summary-toast");
  if (!toast) return;
  const todayStr = toLocalDateStr(new Date());
  const dismissedToday = localStorage.getItem(DAILY_SUMMARY_DISMISSED_KEY) === todayStr;
  const allowedTab = currentPage === "calendar" || currentPage === "assessments";
  const hasItems = toast.dataset.hasItems === "true";

  if (!allowedTab || dismissedToday || !hasItems) {
    toast.classList.add("hidden");
    return;
  }

  toast.classList.remove("hidden");
  const isSticky = currentPage === "calendar";
  if (isSticky) {
    const headerEl = document.querySelector("header");
    const headerH = headerEl ? Math.ceil(headerEl.getBoundingClientRect().height) : 92;
    toast.style.top = `${headerH + 10}px`;
    toast.className =
      "sticky z-30 shadow-sm mb-5 bg-[#ffffff] border border-[#0284c7]/25 border-l-[3px] border-l-[#0284c7] rounded-xl px-4 py-3 text-xs text-[#525252] flex items-start justify-between gap-3";
  } else {
    toast.style.top = "";
    toast.className =
      "mb-5 bg-[#ffffff] border border-[#0284c7]/25 border-l-[3px] border-l-[#0284c7] rounded-xl px-4 py-3 text-xs text-[#525252] flex items-start justify-between gap-3";
  }
}

function dismissDailySummary() {
  const toast = document.getElementById("daily-summary-toast");
  if (toast) toast.classList.add("hidden");
  localStorage.setItem(DAILY_SUMMARY_DISMISSED_KEY, toLocalDateStr(new Date()));
}

async function showOpenAppDailySummary() {
  const items = getDailySummaryItems();
  const todayStr = toLocalDateStr(new Date());

  const toast = document.getElementById("daily-summary-toast");
  const itemsEl = document.getElementById("daily-summary-items");

  if (toast && itemsEl) {
    toast.dataset.hasItems = items.length > 0 ? "true" : "false";
    if (items.length > 0) {
      const toneMap = {
        rose: "bg-[#fff1f2] text-[#be123c] border-[#e11d48]/25 hover:bg-[#ffe4e6]",
        amber: "bg-[#fffbeb] text-[#b45309] border-[#d97706]/25 hover:bg-[#fef3c7]",
        violet: "bg-[#f5f3ff] text-[#6d28d9] border-[#7c3aed]/25 hover:bg-[#ede9fe]",
        sky: "bg-[#f0f9ff] text-[#0369a1] border-[#0284c7]/25 hover:bg-[#e0f2fe]",
      };
      itemsEl.innerHTML = items
        .map(
          (it) =>
            `<button type="button" onclick="${it.action}" class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${toneMap[it.tone] || toneMap.sky}"><span>${it.label}</span><span aria-hidden="true">→</span></button>`,
        )
        .join("");
      lucide.createIcons();
    }
    syncDailySummaryVisibility();
  updateBackToTopVisibility();
  }

  // Also send once-per-day OS notification if the user explicitly enabled local alerts
  const localAlertsOn = localStorage.getItem(LOCAL_ALERTS_KEY) === "true";
  const alreadyNotifiedToday =
    localStorage.getItem(LOCAL_ALERTS_LAST_DAY_KEY) === todayStr;

  if (
    localAlertsOn &&
    !alreadyNotifiedToday &&
    items.length > 0 &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    localStorage.setItem(LOCAL_ALERTS_LAST_DAY_KEY, todayStr);
    const body = items
      .slice(0, 3)
      .map((i) => i.label)
      .join(" • ");
    try {
      const swReg = await getActiveServiceWorkerReg();
      if (swReg) {
        await swReg.showNotification("UIU Tracker — Today's Summary", {
          body,
          icon: "./icons/icon-192.png",
        });
      } else {
        new Notification("UIU Tracker — Today's Summary", {
          body,
          icon: "./icons/icon-192.png",
        });
      }
    } catch (e) {
      console.warn("Open-app local notification skipped:", e);
    }
  }
}

function isFcmConfigured() {
  return (
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    firebaseConfig.messagingSenderId &&
    !firebaseConfig.messagingSenderId.startsWith("YOUR_") &&
    firebaseConfig.appId &&
    !firebaseConfig.appId.startsWith("YOUR_") &&
    FCM_VAPID_KEY &&
    !FCM_VAPID_KEY.startsWith("YOUR_")
  );
}

function hashPushToken(token) {
  let h = 0;
  for (let i = 0; i < token.length; i++) {
    h = (h * 31 + token.charCodeAt(i)) >>> 0;
  }
  return "sub_" + h.toString(36);
}

function updatePushNotificationUi() {
  const btn = document.getElementById("btn-toggle-push");
  const lbl = document.getElementById("push-status-label");
  const mobileBtn = document.getElementById("btn-alerts-mobile");
  const desktopBtn = document.getElementById("btn-alerts-desktop");

  const supported = "Notification" in window && "serviceWorker" in navigator;
  const savedToken = localStorage.getItem(PUSH_TOKEN_KEY);
  const localAlertsOn = localStorage.getItem(LOCAL_ALERTS_KEY) === "true";
  const isGranted = supported && Notification.permission === "granted";
  const isFcmActive = Boolean(savedToken && isGranted);
  const isLocalActive = Boolean(!isFcmActive && localAlertsOn && isGranted);

  const updateHeaderBtn = (el, isMobile) => {
    if (!el) return;
    const labelSpan = el.querySelector("span");
    if (isFcmActive || isLocalActive) {
      el.className = isMobile
        ? "flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#16a34a] bg-[#f0fdf4] hover:bg-[#dcfce7] border border-[#16a34a]/30 rounded-lg transition-colors duration-150"
        : "flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[#16a34a] bg-[#f0fdf4] hover:bg-[#dcfce7] border border-[#16a34a]/30 rounded-lg transition-colors duration-150";
      if (labelSpan) labelSpan.textContent = "Alerts On";
    } else {
      el.className = isMobile
        ? "flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#171717] bg-[#f4f4f5] hover:bg-[#e4e4e7] border border-[#171717]/[0.08] rounded-lg transition-colors duration-150"
        : "flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[#171717] bg-[#f4f4f5] hover:bg-[#e4e4e7] border border-[#171717]/[0.08] rounded-lg transition-colors duration-150";
      if (labelSpan) labelSpan.textContent = "Alerts";
    }
  };
  updateHeaderBtn(mobileBtn, true);
  updateHeaderBtn(desktopBtn, false);

  if (!btn || !lbl) return;

  if (!supported) {
    btn.disabled = true;
    btn.textContent = "Unsupported";
    lbl.textContent = "Browser does not support Web Push";
    return;
  }

  if (Notification.permission === "denied") {
    btn.textContent = "Blocked";
    btn.className =
      "px-3 py-1.5 text-xs font-medium text-[#dc2626] bg-[#f4f4f5] border border-[#dc2626]/25 rounded-lg shrink-0";
    lbl.textContent = "Notifications blocked in browser settings";
  } else if (isFcmActive) {
    btn.textContent = "Disable";
    btn.className =
      "px-3 py-1.5 text-xs font-medium text-[#16a34a] bg-[#f0fdf4] hover:bg-[#dcfce7] border border-[#16a34a]/30 rounded-lg transition-colors duration-150 shrink-0";
    lbl.textContent = "Daily 8:15 AM push alerts active";
  } else if (isLocalActive) {
    btn.textContent = "Disable";
    btn.className =
      "px-3 py-1.5 text-xs font-medium text-[#16a34a] bg-[#f0fdf4] hover:bg-[#dcfce7] border border-[#16a34a]/30 rounded-lg transition-colors duration-150 shrink-0";
    lbl.textContent = "Local browser alerts active (push service blocked)";
  } else {
    btn.textContent = "Enable alerts";
    btn.className =
      "px-3 py-1.5 text-xs font-medium text-white bg-[#0284c7] hover:bg-[#0369a1] rounded-lg transition-colors duration-150 shrink-0";
    lbl.textContent = "Get daily 8:15 AM alerts even when closed";
  }
}

function initForegroundFcmHandler() {
  try {
    if (typeof firebase === "undefined" || !firebase.messaging || !isFcmConfigured()) {
      return;
    }
    const messaging = firebase.messaging();
    messaging.onMessage((payload) => {
      const notif = payload.notification || payload.data || {};
      if (Notification.permission === "granted" && navigator.serviceWorker) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification(notif.title || "UIU Academic Tracker", {
            body: notif.body || "",
            icon: "./icons/icon-192.png",
          });
        });
      }
    });
  } catch (e) {
    console.warn("FCM foreground listener skipped:", e);
  }
}

function openAlertsModal() {
  updatePushNotificationUi();
  const modal = document.getElementById("alerts-modal");
  if (modal) modal.classList.remove("hidden");
  lucide.createIcons();
}

function closeAlertsModal() {
  const modal = document.getElementById("alerts-modal");
  if (modal) modal.classList.add("hidden");
}

async function sendTestNotification() {
  const fb = document.getElementById("push-test-feedback");
  const showFb = (msg, isErr) => {
    if (!fb) return;
    fb.textContent = msg;
    fb.className = isErr
      ? "text-[11px] text-[#dc2626] font-medium"
      : "text-[11px] text-[#16a34a] font-medium";
  };

  if (!("Notification" in window)) {
    showFb("This browser does not support notifications.", true);
    return;
  }

  try {
    const perm =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (perm !== "granted") {
      showFb("Notification permission was not granted.", true);
      updatePushNotificationUi();
      return;
    }

    const swReg = await getActiveServiceWorkerReg();
    if (swReg) {
      await swReg.showNotification("UIU Tracker Test Alert", {
        body: "Notifications are working on this browser!",
        icon: "./icons/icon-192.png",
      });
    } else {
      new Notification("UIU Tracker Test Alert", {
        body: "Notifications are working on this browser!",
        icon: "./icons/icon-192.png",
      });
    }
    showFb("Test notification sent! If you didn't see a popup, check Windows/Phone notification settings.", false);
  } catch (err) {
    showFb("Test failed: " + err.message, true);
  }
}

async function getActiveServiceWorkerReg() {
  if (!("serviceWorker" in navigator)) return null;
  if (
    window.location.protocol !== "https:" &&
    window.location.protocol !== "http:"
  ) {
    return null;
  }
  let reg = await navigator.serviceWorker.getRegistration("./sw.js");
  if (!reg) {
    reg = await navigator.serviceWorker.register("./sw.js");
  }
  // Timeout guard so navigator.serviceWorker.ready never hangs indefinitely
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((resolve) => setTimeout(() => resolve(reg), 3500)),
  ]);
}

async function toggleWebPushSubscription() {
  const lbl = document.getElementById("push-status-label");
  const existingToken = localStorage.getItem(PUSH_TOKEN_KEY);
  const localAlertsOn = localStorage.getItem(LOCAL_ALERTS_KEY) === "true";

  if ((existingToken || localAlertsOn) && Notification.permission === "granted") {
    if (existingToken && db) {
      await db
        .ref("UIU_Calendar_263/push_subscribers/" + hashPushToken(existingToken))
        .remove()
        .catch(() => {});
    }
    localStorage.removeItem(PUSH_TOKEN_KEY);
    localStorage.removeItem(LOCAL_ALERTS_KEY);
    updatePushNotificationUi();
    return;
  }

  if (!isFcmConfigured()) {
    if (lbl) {
      lbl.textContent =
        "Set apiKey, messagingSenderId, appId & FCM_VAPID_KEY in script.js first.";
    }
    return;
  }

  try {
    if (lbl) lbl.textContent = "Requesting permission...";
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      updatePushNotificationUi();
      return;
    }

    const swReg = await getActiveServiceWorkerReg();
    if (!swReg) {
      localStorage.setItem(LOCAL_ALERTS_KEY, "true");
      new Notification("UIU Tracker Local Alerts Enabled", {
        body: "Open-app alerts enabled (background Web Push requires HTTPS/localhost).",
        icon: "./icons/icon-192.png",
      });
      updatePushNotificationUi();
      return;
    }

    // Clear any stale push subscription that can cause "Registration failed - push service error"
    const oldSub = await swReg.pushManager.getSubscription().catch(() => null);
    if (oldSub) {
      await oldSub.unsubscribe().catch(() => {});
    }

    const messaging = firebase.messaging();
    let token = null;
    try {
      token = await messaging.getToken({
        vapidKey: FCM_VAPID_KEY,
        serviceWorkerRegistration: swReg,
      });
    } catch (pushErr) {
      console.warn("FCM push service failed, falling back to local SW alerts:", pushErr);
      localStorage.setItem(LOCAL_ALERTS_KEY, "true");
      await swReg.showNotification("UIU Tracker Local Alerts Enabled", {
        body: "Push service was blocked by this browser/network (e.g. Brave or Incognito), so local open-app alerts are enabled.",
        icon: "./icons/icon-192.png",
      });
      updatePushNotificationUi();
      if (lbl) {
        lbl.textContent =
          "Push service blocked by browser (enable Google Push in Brave/use Chrome); local alerts active.";
      }
      return;
    }

    if (!token) throw new Error("No FCM token returned.");

    localStorage.setItem(PUSH_TOKEN_KEY, token);
    localStorage.removeItem(LOCAL_ALERTS_KEY);
    if (db) {
      await db
        .ref("UIU_Calendar_263/push_subscribers/" + hashPushToken(token))
        .set({
          token,
          syncCode: syncCode || "",
          updatedAt: Date.now(),
        });
    }

    await swReg.showNotification("UIU Tracker Alerts Enabled", {
      body: "You'll receive daily 8:15 AM reminders for classes, assessments & deadlines.",
      icon: "./icons/icon-192.png",
    });

    updatePushNotificationUi();
  } catch (err) {
    console.error("Failed enabling Web Push:", err);
    if (lbl) lbl.textContent = "Could not enable push alerts: " + err.message;
  }
}

async function scheduleCapacitorNotifications() {
  const localNotifs = window.Capacitor?.Plugins?.LocalNotifications;
  if (!localNotifs) return;

  try {
    const perm = await localNotifs.requestPermissions();
    if (perm.display !== "granted") return;

    const notifications = [];
    let notifId = 100;
    const now = new Date();
    const [startH, startM] = (scheduleSettings.startTime || "08:30")
      .split(":")
      .map(Number);

    // Upcoming evaluations reminder (morning of assessment)
    getCombinedEvaluations().forEach((ev) => {
      if (!ev.dateStr || isDatePassed(ev.dateStr)) return;
      const [y, m, d] = ev.dateStr.split("-").map(Number);
      const fireAt = new Date(y, m - 1, d, startH, startM, 0);
      if (fireAt > now) {
        notifications.push({
          id: notifId++,
          title: `${ev.title || ev.code} (${ev.subType || ev.type})`,
          body: ev.desc || "Scheduled today",
          schedule: { at: fireAt },
        });
      }
    });

    if (notifications.length > 0) {
      await localNotifs.schedule({ notifications: notifications.slice(0, 30) });
    }
  } catch (err) {
    console.warn("Capacitor notification scheduling failed:", err);
  }
}

window.addEventListener("storage", () => {
  loadState();
  syncPastClassesAndEvents();
  renderCalendar();
  renderDashboard();
  renderEvaluations();
  renderEvents();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    syncPastClassesAndEvents();
    renderCalendar();
    renderDashboard();
    renderEvaluations();
    applyDefaultExamSectionState();
    renderEvents();
  }
});

// ==========================================
// FACULTY CLASS ROUTINE (OCR + REVIEW + SYNC)
// ==========================================

function escapeRoutineHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatRoutineTimeRange(rawTime) {
  if (!rawTime) return "";
  const m = String(rawTime).match(
    /(\d{1,2})[:.](\d{2})\s*[:.]?\s*([AP]M)\s*[-–]\s*(\d{1,2})[:.](\d{2})\s*[:.]?\s*([AP]M)/i,
  );
  if (!m) return String(rawTime).trim();
  const sh = parseInt(m[1], 10);
  const sm = m[2];
  const sp = m[3].toUpperCase();
  const eh = parseInt(m[4], 10);
  const em = m[5];
  const ep = m[6].toUpperCase();
  if (sp === ep) {
    return `${sh}:${sm}-${eh}:${em} ${ep}`;
  }
  return `${sh}:${sm} ${sp}-${eh}:${em} ${ep}`;
}

function parseRoutineStartMinutes(timeStr) {
  const m = String(timeStr || "").match(
    /(\d{1,2}):(\d{2})(?:\s*([AP]M))?.*?[-–].*?([AP]M)/i,
  );
  if (!m) return 9999;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const period = (m[3] || m[4] || "AM").toUpperCase();
  if (period === "PM" && h < 12) h += 12;
  if (period === "AM" && h === 12) h = 0;
  return h * 60 + min;
}

function formatRoutineEntryText(entry) {
  const prog = (entry.program || "").trim();
  const course = (entry.course || "").trim();
  const sec = (entry.section || "").trim();
  const time = (entry.time || "").trim();
  const room = (entry.room || "").trim();
  const head = prog ? `${prog}-${course}` : course;
  const withSec = sec ? `${head}(${sec})` : head;
  return [withSec, time, room].filter(Boolean).join("-");
}

function preprocessRoutineImageToCanvas(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(3, Math.max(2, 3200 / Math.max(1, img.width)));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const contrasted = Math.min(255, Math.max(0, (lum - 128) * 1.45 + 128));
          d[i] = contrasted;
          d[i + 1] = contrasted;
          d[i + 2] = contrasted;
        }
        ctx.putImageData(imgData, 0, 0);
        URL.revokeObjectURL(url);
        resolve(canvas);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not load routine image."));
    };
    img.src = url;
  });
}

function parseRoutineOcrText(text) {
  const lines = String(text || "").split(/\r?\n/);
  const entries = [];

  lines.forEach((rawLine) => {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) return;
    if (/Program\s+Course\s+Section/i.test(line)) return;

    // Extract Course Code (without credit suffix like "- 1.00" or "- 3.00")
    const courseMatch = line.match(
      /\b([A-Z]{2,5}\s*\d{3,4}[A-Z]?)(?:\s*[-–]\s*\d+(?:\.\d+)?)?/i,
    );
    if (!courseMatch) return;
    const course = courseMatch[1].replace(/\s+/g, " ").toUpperCase();

    // Extract Program (e.g., BSCSE, BSDS, BSEEE)
    const beforeCourse = line.slice(0, courseMatch.index);
    const progMatch = beforeCourse.match(/\b(BS[A-Z]{2,5}|MS[A-Z]{2,5}|BBA|MBA)\b/i);
    const program = progMatch ? progMatch[1].toUpperCase() : "BSCSE";

    const afterCourse = line.slice(courseMatch.index + courseMatch[0].length);

    // Extract Section (1-2 uppercase letters right after course/credit, before numeric counts)
    let section = "";
    const secMatch = afterCourse.match(/^\s*[-–]?\s*(?:\d+(?:\.\d+)?\s+)?([A-Z]{1,2})\b/);
    if (secMatch && !/^(SAT|SUN|MON|TUE|WED|THU|FRI)$/i.test(secMatch[1])) {
      section = secMatch[1].toUpperCase();
    }

    // Extract Time 1
    const timeRegex =
      /(\d{1,2}[:.]\d{2}\s*[:.]?\s*[AP]M\s*[-–]\s*\d{1,2}[:.]\d{2}\s*[:.]?\s*[AP]M)/i;
    const timeMatch = afterCourse.match(timeRegex);
    const time = timeMatch ? formatRoutineTimeRange(timeMatch[1]) : "";

    // Extract Day 1 and optional Day 2
    const dayMatches = [...afterCourse.matchAll(/\b(Sat|Sun|Mon|Tue|Wed|Thu|Fri)\b/gi)].map(
      (m) => m[1].toUpperCase(),
    );
    const day1 = dayMatches[0] || "";
    const day2 = dayMatches.find((d) => d !== day1) || "";

    // Extract Room 1 (immediately after Time 1, stripping "(Computer Lab)" etc.)
    let room = "";
    if (timeMatch) {
      const afterTime = afterCourse.slice(timeMatch.index + timeMatch[0].length);
      const roomSegment = afterTime.split(/\b(?:Sat|Sun|Mon|Tue|Wed|Thu|Fri)\b/i)[0] || "";
      const cleanedSeg = roomSegment.replace(/\([^)]*\)/g, " ").trim();
      const roomMatch = cleanedSeg.match(/\b([A-Z]{0,3}\d{3,4}[A-Z]?)\b/i);
      if (roomMatch) {
        room = roomMatch[1].toUpperCase();
      }
    }

    if (day1 || time) {
      entries.push({
        id: `rt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        program,
        course,
        section,
        day1,
        day2,
        time,
        room,
      });
    }
  });

  return entries;
}

async function handleFacultyRoutineUpload(input) {
  if (!requireRoleSelected("Select your role before uploading class routine images.")) {
    if (input) input.value = "";
    return;
  }
  const files = Array.from(input?.files || []).slice(0, 2);
  if (files.length === 0) return;

  const statusEl = document.getElementById("routine-upload-status");
  if (typeof Tesseract === "undefined") {
    if (statusEl) {
      statusEl.textContent = "OCR library unavailable. Use Review / Edit to add rows manually.";
    }
    return;
  }

  try {
    const parsedAll = [];
    for (let i = 0; i < files.length; i++) {
      if (statusEl) {
        statusEl.textContent = `Scanning image ${i + 1} of ${files.length}...`;
      }
      const canvas = await preprocessRoutineImageToCanvas(files[i]);
      const result = await Tesseract.recognize(canvas, "eng");
      const parsed = parseRoutineOcrText(result?.data?.text || "");
      parsedAll.push(...parsed);
    }

    // Deduplicate against existing or between the two uploaded images
    const seen = new Set();
    const merged = [];
    [...getActiveRoutineEntries(), ...parsedAll].forEach((entry) => {
      const key = [
        entry.program,
        entry.course,
        entry.section,
        entry.day1,
        entry.day2,
        entry.time,
      ]
        .map((v) => String(v || "").trim().toUpperCase())
        .join("|");
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(entry);
      }
    });

    setActiveRoutineEntries(merged);
    saveState();
    renderRoutineReviewList();
    renderCalendar();
    showOpenAppDailySummary();
    syncDailySummaryVisibility();

    const panel = document.getElementById("routine-review-panel");
    if (panel && parsedAll.length === 0) {
      panel.classList.remove("hidden");
    }

    if (statusEl) {
      statusEl.textContent =
        parsedAll.length > 0
          ? `Synced ${merged.length} class(es) from ${files.length} image(s). Click Review / Edit if any digit needs tweaking.`
          : "No rows auto-detected from image. Add or edit rows in the review panel below.";
    }
  } catch (err) {
    console.error("Faculty routine OCR failed:", err);
    if (statusEl) {
      statusEl.textContent = "Could not read routine image. You can add rows manually via Review / Edit.";
    }
  } finally {
    input.value = "";
  }
}

function renderCourseProgressCards() {
  const section = document.getElementById("course-progress-section");
  const grid = document.getElementById("course-progress-grid");
  if (!section || !grid) return;

  const entries = getActiveRoutineEntries() || [];
  if (entries.length === 0) {
    section.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }

  section.classList.remove("hidden");
  grid.innerHTML = entries
    .map((entry) => {
      const tracks = new Set([entry.day1, entry.day2].filter(Boolean));
      const matching = ALL_CLASSES.filter((c) => tracks.has(c.track));
      const total = matching.length;
      const held = matching.filter((c) => completedClasses.has(c.id)).length;
      const remaining = Math.max(0, total - held);
      const pct = total > 0 ? Math.round((held / total) * 100) : 0;
      const unit = !entry.day2 ? "labs" : "classes";
      const trackLabel = entry.day2
        ? `${entry.day1}/${entry.day2}`
        : entry.day1 || "—";
      const title = `${entry.course || "Course"}${entry.section ? ` (${entry.section})` : ""}`;
      const metaParts = [entry.time, entry.room ? `Rm ${entry.room}` : ""]
        .filter(Boolean)
        .join(" · ");

      return `
        <div class="glass-card p-3.5 rounded-xl border border-[#171717]/[0.08] space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-[#171717] truncate">${escapeRoutineHtml(title)}</span>
            <span class="text-[10px] font-medium px-2 py-0.5 rounded bg-[#f4f4f5] text-[#525252] border border-[#171717]/[0.08] shrink-0">${escapeRoutineHtml(trackLabel)}</span>
          </div>
          <div class="flex items-baseline justify-between gap-2 tabular-nums">
            <span class="text-sm font-semibold text-[#0284c7]">${held}/${total} <span class="text-[11px] font-normal text-[#525252]">${unit}</span></span>
            <span class="text-[11px] text-[#737373]">${remaining} remaining</span>
          </div>
          <div class="w-full bg-[#f4f4f5] h-1.5 rounded-full overflow-hidden">
            <div class="bg-[#0284c7] h-full rounded-full transition-[width] duration-500" style="width: ${pct}%"></div>
          </div>
          ${metaParts ? `<p class="text-[10px] text-[#737373] truncate">${escapeRoutineHtml(metaParts)}</p>` : ""}
        </div>
      `;
    })
    .join("");
}

function renderRoutineReviewList() {
  if (typeof renderCourseFilterChips === "function") {
    renderCourseFilterChips();
  }
  const listEl = document.getElementById("routine-review-list");
  const reviewBtn = document.getElementById("btn-review-routine");
  const clearBtn = document.getElementById("btn-clear-routine");
  const statusEl = document.getElementById("routine-upload-status");
  if (!listEl) return;

  const activeEntries = getActiveRoutineEntries();
  const hasEntries = activeEntries.length > 0;
  if (reviewBtn) reviewBtn.classList.toggle("hidden", !hasEntries);
  if (clearBtn) clearBtn.classList.toggle("hidden", !hasEntries);
  if (statusEl) {
    if (hasEntries) {
      statusEl.textContent = `${activeEntries.length} routine class(es) synced to calendar tiles.`;
    } else {
      statusEl.textContent =
        userRole === "student"
          ? "Drag & drop 1–2 UCAM routine images here, or click Upload"
          : "Drag & drop 1–2 routine images here, or click Upload (BSCSE / BSDS)";
    }
  }

  if (!hasEntries) {
    listEl.innerHTML = `<p class="text-[11px] text-slate-400 italic">No routine classes added yet.</p>`;
    return;
  }

  const dayOptions = ["", "SAT", "SUN", "TUE", "WED"];
  listEl.innerHTML = activeEntries
    .map((entry, idx) => {
      const d1Opts = dayOptions
        .map(
          (d) =>
            `<option value="${d}" ${entry.day1 === d ? "selected" : ""}>${d || "Day 1"}</option>`,
        )
        .join("");
      const d2Opts = dayOptions
        .map(
          (d) =>
            `<option value="${d}" ${entry.day2 === d ? "selected" : ""}>${d || "None (Lab)"}</option>`,
        )
        .join("");

      return `
        <div class="grid grid-cols-2 sm:grid-cols-8 gap-1.5 items-center bg-slate-50 border border-slate-200 rounded-lg p-2">
          <input type="text" value="${escapeRoutineHtml(entry.program)}" onchange="updateRoutineRow(${idx}, 'program', this.value)" placeholder="Program" class="px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500" />
          <input type="text" value="${escapeRoutineHtml(entry.course)}" onchange="updateRoutineRow(${idx}, 'course', this.value)" placeholder="Course" class="px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500" />
          <input type="text" value="${escapeRoutineHtml(entry.section)}" onchange="updateRoutineRow(${idx}, 'section', this.value)" placeholder="Sec" class="px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500" />
          <select onchange="updateRoutineRow(${idx}, 'day1', this.value)" class="px-1.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500">${d1Opts}</select>
          <select onchange="updateRoutineRow(${idx}, 'day2', this.value)" class="px-1.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500">${d2Opts}</select>
          <input type="text" value="${escapeRoutineHtml(entry.time)}" onchange="updateRoutineRow(${idx}, 'time', this.value)" placeholder="2:00-4:30 PM" class="sm:col-span-2 px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500" />
          <div class="flex items-center gap-1">
            <input type="text" value="${escapeRoutineHtml(entry.room)}" onchange="updateRoutineRow(${idx}, 'room', this.value)" placeholder="Room" class="w-full px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded focus:outline-none focus:border-brand-500" />
            <button type="button" onclick="removeRoutineRow(${idx})" title="Remove row" class="p-1 text-rose-500 hover:bg-rose-50 rounded shrink-0">
              <i data-lucide="x" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      `;
    })
    .join("");

  if (typeof lucide !== "undefined") lucide.createIcons();
}

let lastExamExpandState = { midterm: null, final: null };

function startLiveCutoffWatcher() {
  lastExamExpandState = {
    midterm: shouldExpandExamSchedule(MIDTERM_DAYS),
    final: shouldExpandExamSchedule(FINAL_DAYS),
  };

  setInterval(() => {
    const midNow = shouldExpandExamSchedule(MIDTERM_DAYS);
    const finNow = shouldExpandExamSchedule(FINAL_DAYS);

    if (lastExamExpandState.midterm && !midNow) {
      const sec = document.getElementById("midterm-section");
      const arrow = document.getElementById("midterm-section-arrow");
      if (sec) sec.classList.add("hidden");
      if (arrow) arrow.classList.remove("rotate-180");
    }
    if (lastExamExpandState.final && !finNow) {
      const sec = document.getElementById("final-section");
      const arrow = document.getElementById("final-section-arrow");
      if (sec) sec.classList.add("hidden");
      if (arrow) arrow.classList.remove("rotate-180");
    }

    if (
      (lastExamExpandState.midterm && !midNow) ||
      (lastExamExpandState.final && !finNow)
    ) {
      syncPastClassesAndEvents();
      updateHeaderAndBanners();
      renderCalendar();
      renderDashboard();
      renderEvaluations();
      renderEvents();
    }

    lastExamExpandState = { midterm: midNow, final: finNow };
  }, 60000);
}

function updateRoutineRow(idx, field, value) {
  const entries = getActiveRoutineEntries();
  if (!entries[idx]) return;
  const cleaned =
    field === "program" || field === "course" || field === "section" || field === "day1" || field === "day2" || field === "room"
      ? String(value || "").trim().toUpperCase()
      : String(value || "").trim();
  entries[idx][field] = cleaned;
  saveState();
  renderCourseFilterChips();
  renderCalendar();
}

function addBlankRoutineRow() {
  if (!requireRoleSelected("Select your role before adding routine rows.")) return;
  const entries = getActiveRoutineEntries();
  entries.push({
    id: `rt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    program: "BSCSE",
    course: "",
    section: "",
    day1: "SAT",
    day2: "",
    time: "",
    room: "",
  });
  saveState();
  renderRoutineReviewList();
  const panel = document.getElementById("routine-review-panel");
  if (panel) panel.classList.remove("hidden");
}

function removeRoutineRow(idx) {
  const entries = getActiveRoutineEntries();
  entries.splice(idx, 1);
  saveState();
  renderRoutineReviewList();
  renderCalendar();
}

function clearFacultyRoutine() {
  setActiveRoutineEntries([]);
  saveState();
  renderRoutineReviewList();
  renderCalendar();
  const panel = document.getElementById("routine-review-panel");
  if (panel) panel.classList.add("hidden");
}

function hasSelectedRole() {
  return userRole === "faculty" || userRole === "student";
}

function requireRoleSelected(promptReason) {
  if (hasSelectedRole()) return true;
  openRoleSelectModal(promptReason);
  return false;
}

function requireRoleBeforeFilePicker(event, promptReason) {
  if (hasSelectedRole()) return true;
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }
  openRoleSelectModal(promptReason);
  return false;
}

function openRoleSelectModal(reasonText) {
  if (hasSelectedRole()) return;
  pendingRoleSelection = "";
  const modal = document.getElementById("role-select-modal");
  const reasonEl = document.getElementById("role-modal-reason");
  const confirmBtn = document.getElementById("btn-confirm-role");

  if (reasonEl) {
    if (reasonText) {
      reasonEl.textContent = reasonText;
      reasonEl.classList.remove("hidden");
    } else {
      reasonEl.textContent = "";
      reasonEl.classList.add("hidden");
    }
  }
  if (confirmBtn) confirmBtn.disabled = true;

  ["faculty", "student"].forEach((r) => {
    const card = document.getElementById(`role-choice-${r}`);
    if (card) {
      card.classList.remove("border-[#0284c7]", "bg-[#f0f9ff]", "ring-2", "ring-[#0284c7]/25");
    }
  });

  if (modal) modal.classList.remove("hidden");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function closeRoleSelectModal() {
  const modal = document.getElementById("role-select-modal");
  if (modal) modal.classList.add("hidden");
}

function selectPendingRole(role) {
  if (hasSelectedRole()) return;
  pendingRoleSelection = role === "student" ? "student" : "faculty";
  const confirmBtn = document.getElementById("btn-confirm-role");
  if (confirmBtn) confirmBtn.disabled = false;

  ["faculty", "student"].forEach((r) => {
    const card = document.getElementById(`role-choice-${r}`);
    if (!card) return;
    const active = r === pendingRoleSelection;
    card.classList.toggle("border-[#0284c7]", active);
    card.classList.toggle("bg-[#f0f9ff]", active);
    card.classList.toggle("ring-2", active);
    card.classList.toggle("ring-[#0284c7]/25", active);
  });
}

function confirmUserRole() {
  if (hasSelectedRole()) return;
  if (pendingRoleSelection !== "faculty" && pendingRoleSelection !== "student") return;
  setUserRole(pendingRoleSelection);
  closeRoleSelectModal();
}

function syncRoleUi() {
  const locked = hasSelectedRole();
  const isStudent = userRole === "student";
  const isFaculty = userRole === "faculty";

  ["role-btn-mobile", "role-btn-desktop"].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    if (locked) {
      const label = isStudent ? "Student" : "Faculty";
      btn.disabled = true;
      btn.onclick = null;
      btn.title = "Role is permanently locked once selected";
      btn.className = id === "role-btn-mobile"
        ? "inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#171717] bg-[#f4f4f5] border border-[#171717]/[0.12] rounded-lg cursor-default"
        : "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#171717] bg-[#f4f4f5] border border-[#171717]/[0.12] rounded-lg cursor-default";
      btn.innerHTML = `<i data-lucide="lock" class="w-3.5 h-3.5 text-[#525252]"></i><span>${label}</span>`;
    } else {
      btn.disabled = false;
      btn.onclick = () => openRoleSelectModal();
      btn.title = "Select Faculty or Student role";
      btn.className = id === "role-btn-mobile"
        ? "inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0284c7] hover:bg-[#0369a1] rounded-lg transition-colors duration-150 cursor-pointer"
        : "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0284c7] hover:bg-[#0369a1] rounded-lg transition-colors duration-150 cursor-pointer";
      btn.innerHTML = `<i data-lucide="user-check" class="w-3.5 h-3.5"></i><span>Select role</span>`;
    }
  });

  const routineTitleEl = document.getElementById("routine-card-title");
  if (routineTitleEl) {
    routineTitleEl.textContent = isStudent
      ? "Student class routine"
      : isFaculty
        ? "Faculty class routine"
        : "Class routine";
  }

  const summaryTitleEl = document.getElementById("daily-summary-title");
  if (summaryTitleEl) {
    summaryTitleEl.textContent = isStudent
      ? "Today's Summary · Student"
      : isFaculty
        ? "Today's Summary · Faculty"
        : "Today's Summary";
  }

  ["midterm-upload-dropzone", "final-upload-dropzone"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", isStudent);
  });
  if (isStudent) {
    ["midterm-upload-preview", "final-upload-preview"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });
  }
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setUserRole(role) {
  if (hasSelectedRole()) return;
  if (role !== "student" && role !== "faculty") return;
  userRole = role;
  saveState();
  syncRoleUi();
  renderRoutineReviewList();
  renderCalendar();
  renderEvaluations();
  showOpenAppDailySummary();
  syncDailySummaryVisibility();
}

function handleDropzoneDragOver(event, el) {
  event.preventDefault();
  event.stopPropagation();
  if (el && el.dataset && el.dataset.disabled === "true") {
    if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    return;
  }
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "copy";
  }
  if (!el) return;
  el.classList.add("dropzone-active");
}

function handleDropzoneDragLeave(event, el) {
  event.preventDefault();
  event.stopPropagation();
  if (!el) return;
  if (event.relatedTarget && el.contains(event.relatedTarget)) return;
  el.classList.remove("dropzone-active");
}

function handleRoutineFileDrop(event, el) {
  event.preventDefault();
  event.stopPropagation();
  if (el) {
    el.classList.remove("dropzone-active");
  }
  if (!requireRoleSelected("Select your role before uploading class routine images.")) return;
  const files = Array.from(event.dataTransfer?.files || []).filter(
    (f) =>
      f.type.startsWith("image/") ||
      /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name || ""),
  );
  if (files.length === 0) {
    const statusEl = document.getElementById("routine-upload-status");
    if (statusEl) {
      statusEl.textContent = "Please drop image files (PNG, JPG, WEBP) for the routine.";
    }
    return;
  }
  handleFacultyRoutineUpload({ files: files.slice(0, 2) });
}

function handleScheduleFileDrop(event, el, examType) {
  event.preventDefault();
  event.stopPropagation();
  if (el) {
    el.classList.remove("dropzone-active");
  }
  if (!requireRoleSelected("Select your role before uploading materials.")) return;
  if (isExamWindowCompleted(examType)) return;
  const pdfFile = Array.from(event.dataTransfer?.files || []).find(
    (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"),
  );
  if (!pdfFile) {
    const statusEl = document.getElementById(`${examType}-upload-status`);
    const previewEl = document.getElementById(`${examType}-upload-preview`);
    if (previewEl) previewEl.classList.remove("hidden");
    if (statusEl) statusEl.textContent = "Please drop a PDF file.";
    return;
  }
  handleScheduleUpload({ files: [pdfFile] }, examType);
}
