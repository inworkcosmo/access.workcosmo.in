import { PERMISSIONS, ROLE_DEFINITIONS, getAllRoles } from "./config/rbac.js";
import {
    COMPANY_MODULES,
    companyAiCreditsRemaining,
    isAiModuleEnabled,
    normalizeModulesEnabled
} from "./config/modules.js";
import {
    canAccessModule,
    canAddUser,
    hasPermission
} from "./services/accessControlService.js";
import { watchAuth, login, logout, loadAccessSession } from "./services/authService.js";
import {
    DEFAULT_BASE_CHARGE,
    DEFAULT_CHECKPOINTS,
    normalizeCheckpoints,
    calculateCheckpointBilling,
    createCompanyWorkspace,
    getCompanyUsers,
    inviteUser,
    assignRole,
    updateCompanyWorkspace
} from "./services/companyService.js";
import {
    createRecord,
    listCollection,
    getRecord,
    updateRecord,
    deleteRecord,
    setRecord,
    listByCompany
} from "./services/firestoreService.js";
// billing features removed
import { escapeHtml, formatDate, formatDateTime, inr, initials, percent } from "./utils/format.js";
import { toast } from "./utils/toast.js";
import { listSystemRoles } from "./services/roleService.js";
import { auth, secondaryAuth } from "./services/firebase.js";
import { createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { openModal } from "./components/modal.js";

const app = document.getElementById("app");

const views = {
    overview: {
        icon: "fa-gauge-high",
        label: "Overview",
        title: "Owner Control Center",
        subtitle: "Review system status, user usage, recent leads, and manual billing metrics."
    },
    companies: {
        icon: "fa-building-shield",
        label: "Companies",
        title: "Company Workspaces",
        subtitle: "Manually provision and configure client tenant workspaces."
    },
    users: {
        icon: "fa-users-gear",
        label: "Users",
        title: "User Management",
        subtitle: "Invite company users, enforce limits, and manage authentication accounts."
    },
    roles: {
        icon: "fa-user-lock",
        label: "Roles",
        title: "Roles & Permissions",
        subtitle: "Fixed authorization profiles and permissions matrix for Work Cosmo."
    },
    // billing view removed
    contacts: {
        icon: "fa-address-book",
        label: "Contacts",
        title: "Website Leads",
        subtitle: "Review website contact form submissions and CTA requests."
    },
    emails: {
        icon: "fa-envelope",
        label: "Emails",
        title: "Email Management",
        subtitle: "Manage shared email credentials and assigned mailboxes for client portals."
    },
    tickets: {
        icon: "fa-ticket",
        label: "Support Tickets",
        title: "Support Tickets",
        subtitle: "Review and manage support requests raised by company workspace users."
    }
};

let state = {
    view: "overview",
    session: null,
    companies: [],
    users: [],
    emails: [],
    // billingRecords removed
    contactMessages: [],
    supportTickets: [],
    emailSearch: "",
    userSearch: "",
    userCompanyFilter: "",
    userRoleFilter: "",
    // billingCompanyFilter removed
    contactStatusFilter: "",
    contactSearch: "",
    ticketStatusFilter: "",
    ticketSearch: ""
};

document.addEventListener("DOMContentLoaded", () => {
    renderShell();
    watchAuth(async (firebaseUser) => {
        try {
            state.session = await loadAccessSession(firebaseUser);
            if (!state.session?.blocked) {
                await loadData();
            }
            renderShell();
        } catch (error) {
            console.error(error);
            renderLogin(error.message);
        }
    });
});

async function loadData() {
    const [companies, users, emails, contactMessages, supportTickets] = await Promise.all([
        safeList("companies"),
        safeList("users"),
        safeList("emails"),
        safeList("contact_messages"),
        safeList("supportTickets")
    ]);

    state = {
        ...state,
        companies,
        users,
        emails,
        contactMessages,
        supportTickets
    };

    // Add utility to window to fix misaligned user IDs
    window.fixMisalignedUsers = async () => {
        let fixedCount = 0;
        for (const u of state.users) {
            if (u.id && u.userId && u.id !== u.userId) {
                console.log(`Fixing misaligned user: ${u.email} (Old ID: ${u.id}, New ID: ${u.userId})`);
                await setRecord("users", u.userId, { ...u });
                await deleteRecord("users", u.id);
                fixedCount++;
            }
        }
        if (fixedCount > 0) {
            alert(`Fixed ${fixedCount} misaligned users! Please refresh the page.`);
        } else {
            alert("No misaligned users found.");
        }
    };
}

async function safeList(path) {
    try {
        return await listCollection(path);
    } catch (error) {
        if (error.code === "permission-denied" || error.message.includes("permissions")) {
            console.warn(`${path} is blocked by Firestore rules for this account.`);
            return [];
        }
        throw error;
    }
}

function renderShell() {
    if (!state.session?.firebaseUser) {
        renderLogin();
        return;
    }

    if (state.session.blocked) {
        renderExpired();
        return;
    }

    const current = views[state.view];
    app.className = "";
    app.innerHTML = `
        <div class="grid grid-cols-1 md:grid-cols-[320px_1fr] min-h-screen bg-transparent">
            <aside class="sticky top-0 h-screen flex flex-col gap-6 p-6 bg-gradient-to-br from-slate-50 via-white to-blue-50/30 backdrop-blur-xl border-r border-slate-200 shadow-[4px_0_24px_rgba(0,0,0,0.08)] z-10">
                <div class="flex items-center gap-3 mb-2">
                    <div class="w-14 h-14 bg-gradient-to-br from-blue-500 via-purple-500 to-pink-500 rounded-2xl flex items-center justify-center text-white text-2xl shadow-lg shadow-blue-500/30"><i class="fas fa-shield-halved"></i></div>
                    <div>
                        <span class="block text-xl font-black text-slate-900">Work Cosmo</span>
                        <span class="text-xs text-slate-500 font-bold tracking-wider">CONTROL CENTER</span>
                    </div>
                </div>
                <div class="h-1 bg-gradient-to-r from-blue-200 via-purple-200 to-transparent rounded-full"></div>
                <nav class="grid gap-2">
                    ${Object.entries(views)
            .map(
                ([key, view]) => `
                        <button class="w-full flex items-center gap-3 px-4 py-4 rounded-xl font-bold text-lg transition-all ${key === state.view ? "text-blue-600 bg-gradient-to-r from-blue-50 to-indigo-50 shadow-md shadow-blue-100 border-l-4 border-blue-600" : "text-slate-600 hover:text-slate-900 hover:bg-white/70"}" data-view="${key}">
                            <i class="fas ${view.icon} text-xl"></i>
                            <span>${view.label}</span>
                        </button>
                    `
            )
            .join("")}
                </nav>
                    <div class="mt-auto p-5 bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border-2 border-blue-200 shadow-md">
                    <div class="flex items-center gap-3 mb-4">
                        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white text-lg shadow-md">
                            <i class="fas fa-user-shield"></i>
                        </div>
                        <div class="flex-1 overflow-hidden">
                            <strong class="block text-sm text-slate-800 truncate font-black">${escapeHtml(state.session.company?.companyName || "Platform Admin")}</strong>
                            <span class="block text-xs text-slate-500 mt-1 font-bold">${state.session.adminMode ? "🔐 SUPER ADMIN" : escapeHtml(state.session.user?.role || "Admin").toUpperCase()}</span>
                        </div>
                    </div>
                    <button class="w-full flex items-center justify-center gap-2 px-4 py-2.5 font-bold rounded-lg text-red-600 bg-red-50 hover:bg-red-100 transition-all border border-red-200" id="logoutButton" type="button">
                        <i class="fas fa-power-off"></i> Sign Out
                    </button>
                </div>
            </aside>
            <main class="min-w-0 p-6 md:p-8">
                <header class="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8 bg-gradient-to-r from-slate-50 via-blue-50 to-indigo-50 backdrop-blur-md p-8 rounded-3xl border border-slate-200 shadow-lg">
                    <div class="flex flex-col">
                        <h1 class="text-5xl font-black text-slate-900 mb-3">${current.title}</h1>
                        <p class="text-lg text-slate-600 font-medium">${current.subtitle}</p>
                    </div>
                    <div class="flex gap-3 flex-wrap">
                        <button class="inline-flex items-center justify-center gap-2 px-6 py-3 font-bold rounded-xl bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-md transition-all" id="refreshButton" type="button">
                            <i class="fas fa-rotate"></i> <span>Sync Data</span>
                        </button>
                        <button class="inline-flex items-center justify-center gap-2 px-6 py-3 font-bold rounded-xl bg-gradient-to-r from-blue-600 to-pink-500 text-white hover:scale-[1.02] hover:shadow-lg hover:shadow-pink-500/25 transition-all" id="primaryAction" type="button">
                            <i class="fas fa-plus"></i> <span>${primaryActionLabel()}</span>
                        </button>
                    </div>
                </header>
                <section id="viewRoot" class="animate-fade-in">${renderView()}</section>
            </main>
        </div>
    `;
    bindShellEvents();
    bindViewEvents();
}

function renderLogin(error = "") {
    app.className = "min-h-screen flex items-center justify-center p-6";
    app.innerHTML = `
        <form class="bg-white/80 backdrop-blur-xl border border-slate-200 p-8 md:p-10 rounded-3xl shadow-2xl shadow-blue-900/10 max-w-sm w-full grid gap-6 animate-slide-up" id="loginForm">
            <div class="w-16 h-16 bg-gradient-to-br from-blue-500 to-pink-500 rounded-2xl flex items-center justify-center text-slate-900 text-2xl mx-auto shadow-lg shadow-pink-500/20">
                <i class="fas fa-shield-halved"></i>
            </div>
            <div class="text-center">
                <h1 class="text-2xl font-black text-slate-900 mb-2">Work Cosmo Access</h1>
                <p class="text-sm font-medium text-slate-500">Private owner login portal.</p>
            </div>
            ${error ? `<div class="px-3 py-2 rounded-lg bg-red-50 text-red-600 text-sm font-bold border border-red-100 text-center">${escapeHtml(error)}</div>` : ""}
            <div class="grid gap-1.5">
                <label for="loginEmail" class="text-sm font-bold text-slate-700">Email</label>
                <input id="loginEmail" type="email" autocomplete="email" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-1.5">
                <label for="loginPassword" class="text-sm font-bold text-slate-700">Password</label>
                <input id="loginPassword" type="password" autocomplete="current-password" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <button class="w-full inline-flex items-center justify-center gap-2 px-5 py-3 font-bold rounded-xl bg-gradient-to-r from-blue-600 to-pink-500 text-slate-900 hover:scale-[1.02] hover:shadow-lg hover:shadow-pink-500/25 transition-all mt-2" type="submit"><i class="fas fa-lock"></i> Sign In</button>
        </form>
    `;
    document.getElementById("loginForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            await login(
                document.getElementById("loginEmail").value.trim(),
                document.getElementById("loginPassword").value
            );
        } catch (loginError) {
            toast(loginError.message, true);
        }
    });
}

function renderExpired() {
    app.className = "min-h-screen flex items-center justify-center p-6";
    app.innerHTML = `
        <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-2xl p-8 shadow-2xl shadow-slate-200 max-w-md w-full text-center">
            <p class="text-xs font-black tracking-widest uppercase text-pink-500 mb-2">${state.session.ownerOnly ? "Owner access required" : "Subscription required"}</p>
            <h1 class="text-2xl font-black text-slate-900 mb-4">${state.session.ownerOnly ? "This account is not an admin" : "Access is paused"}</h1>
            <p class="text-slate-500 text-sm mb-6">${escapeHtml(state.session.blockedReason || "Subscription inactive. Contact Work Cosmo to restore access.")}</p>
            ${state.session.ownerOnly ? `<p class="text-slate-500 text-sm mb-6">Create that Firestore document once, then refresh and sign in again.</p>` : ""}
            <div class="flex justify-center gap-3 flex-wrap">
                <button class="inline-flex items-center justify-center gap-2 px-4 py-2 font-bold rounded-xl bg-gradient-to-r from-blue-600 to-pink-500 text-slate-900 hover:scale-[1.02] transition-all" id="billingRetry"><i class="fas fa-copy"></i> Copy UID</button>
                <button class="inline-flex items-center justify-center gap-2 px-4 py-2 font-bold rounded-xl bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 shadow-sm transition-all" id="logoutButton"><i class="fas fa-arrow-right-from-bracket"></i> Logout</button>
            </div>
        </div>
    `;
    document.getElementById("logoutButton").addEventListener("click", logout);
    document.getElementById("billingRetry").addEventListener("click", () => {
        navigator.clipboard?.writeText(state.session.firebaseUser?.uid || "");
        toast("UID copied.");
    });
}

function renderView() {
    switch (state.view) {
        case "companies":
            return renderCompanies();
        case "users":
            return renderUsers();
        case "roles":
            return renderRoles();
        case "contacts":
            return renderContacts();
        case "emails":
            return renderEmails();
        case "tickets":
            return renderTickets();
        default:
            return renderOverview();
    }
}

function metric(title, value, icon = "fa-chart-simple", color = "blue", subtitle = "") {
    const palette = {
        blue: "from-blue-500 to-indigo-500",
        emerald: "from-emerald-400 to-emerald-500",
        indigo: "from-indigo-500 to-violet-500",
        rose: "from-rose-500 to-pink-500",
        amber: "from-amber-400 to-orange-500",
        cyan: "from-cyan-400 to-blue-500",
        teal: "from-teal-400 to-emerald-500",
        purple: "from-purple-500 to-pink-500",
        soft: "from-slate-400 to-slate-500"
    };
    const bgPalette = {
        blue: "bg-blue-50",
        emerald: "bg-emerald-50",
        indigo: "bg-indigo-50",
        rose: "bg-rose-50",
        amber: "bg-amber-50",
        cyan: "bg-cyan-50",
        teal: "bg-teal-50",
        purple: "bg-purple-50",
        soft: "bg-slate-50"
    };
    const grad = palette[color] || palette.blue;
    const bg = bgPalette[color] || bgPalette.blue;
    return `
        <div class="p-6 rounded-2xl ${bg} border border-slate-100 shadow-md hover:shadow-lg transition-shadow">
            <div class="flex items-start gap-4">
                <div class="w-16 h-16 rounded-xl bg-gradient-to-br ${grad} flex items-center justify-center text-white text-2xl shadow-lg">
                    <i class="fas ${icon}"></i>
                </div>
                <div class="flex-1">
                    <div class="text-xs font-black uppercase tracking-wider text-slate-500">${escapeHtml(title)}</div>
                    <div class="text-4xl font-black text-slate-900 mt-2">${escapeHtml(String(value))}</div>
                    ${subtitle ? `<div class="text-sm text-slate-600 mt-1 font-medium">${escapeHtml(subtitle)}</div>` : ""}
                </div>
            </div>
        </div>
    `;
}

function renderOverview() {
    const totalCompanies = state.companies.length;
    const totalUsers = state.users.length;
    const totalLeads = state.contactMessages.length;
    const totalEmails = state.emails.length;
    const activeUsers = state.users.filter(u => u.status === "active").length;
    const blockedCompanies = state.companies.filter(c => c.status === "blocked").length;
    const avgUsersPerCompany = totalCompanies > 0 ? Math.round(totalUsers / totalCompanies) : 0;

    return `
        <div class="grid gap-8">
            <!-- Main Metrics -->\n            <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                ${metric("Active Companies", totalCompanies, "fa-building-shield", "emerald", "Managed workspaces")}
                ${metric("Total Users", totalUsers, "fa-users", "blue", `${activeUsers} active`)}
                ${metric("Website Leads", totalLeads, "fa-address-book", "indigo", "Recent submissions")}
                ${metric("Email Configs", totalEmails, "fa-envelope-open", "rose", "Managed mailboxes")}
            </section>

            <!-- Secondary Metrics -->\n            <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                ${metric("Avg Users/Company", avgUsersPerCompany, "fa-chart-line", "cyan")}
                ${metric("Suspended Companies", blockedCompanies, "fa-ban", "amber")}
                ${metric("Role Profiles", Object.keys(ROLE_DEFINITIONS).length, "fa-user-lock", "purple")}
            </section>

            <!-- Configuration & System Status -->\n            <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <!-- System Configuration Card -->\n                <div class="lg:col-span-2 bg-gradient-to-br from-slate-50 to-blue-50/30 backdrop-blur-xl border border-slate-200 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden">
                    <div class="p-6 border-b border-slate-200 bg-gradient-to-r from-slate-50 to-blue-50">
                        <h3 class="text-xl font-black text-slate-800 flex items-center gap-2"><i class="fas fa-cogs text-blue-600"></i> System Configuration</h3>
                        <p class="text-sm text-slate-600 font-medium mt-1">Core platform settings and features</p>
                    </div>
                    <div class="p-6 grid gap-4">
                        <div class="p-4 rounded-xl bg-white border border-slate-100 hover:border-blue-200 transition-all">
                            <div class="flex justify-between items-start mb-2">
                                <div class="font-bold text-slate-800">Module System</div>
                                <span class="px-2 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-lg">ACTIVE</span>
                            </div>
                            <p class="text-sm text-slate-600">2 active modules enabled: Hire, AI</p>
                        </div>
                        <div class="p-4 rounded-xl bg-white border border-slate-100 hover:border-emerald-200 transition-all">
                            <div class="flex justify-between items-start mb-2">
                                <div class="font-bold text-slate-800">RBAC Engine</div>
                                <span class="px-2 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-lg">ACTIVE</span>
                            </div>
                            <p class="text-sm text-slate-600">${Object.keys(ROLE_DEFINITIONS).length} role profiles, permission-based access control</p>
                        </div>
                        <div class="p-4 rounded-xl bg-white border border-slate-100 hover:border-purple-200 transition-all">
                            <div class="flex justify-between items-start mb-2">
                                <div class="font-bold text-slate-800">SSO & Auth</div>
                                <span class="px-2 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-lg">ACTIVE</span>
                            </div>
                            <p class="text-sm text-slate-600">Firebase Auth with custom provisioning flows</p>
                        </div>
                    </div>
                </div>

                <!-- Workspace Usage Card -->\n                <div class="bg-gradient-to-br from-emerald-50 to-teal-50/30 backdrop-blur-xl border border-slate-200 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden">
                    <div class="p-6 border-b border-slate-200 bg-gradient-to-r from-emerald-50 to-teal-50">
                        <h3 class="text-lg font-black text-slate-800 flex items-center gap-2"><i class="fas fa-chart-pie text-emerald-600"></i> Usage</h3>
                        <p class="text-sm text-slate-600 font-medium mt-1">Top workspaces</p>
                    </div>
                    <div class="p-6">
                        ${companyUsageList()}
                    </div>
                </div>
            </div>

            <!-- Feature Matrix -->\n            <div class="bg-gradient-to-br from-purple-50 to-pink-50/30 backdrop-blur-xl border border-slate-200 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden">
                <div class="p-6 border-b border-slate-200 bg-gradient-to-r from-purple-50 to-pink-50">
                    <h3 class="text-xl font-black text-slate-800 flex items-center gap-2"><i class="fas fa-star text-purple-600"></i> Available Features</h3>
                    <p class="text-sm text-slate-600 font-medium mt-1">Platform capabilities and modules</p>
                </div>
                <div class="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div class="p-4 rounded-xl border-2 border-blue-200 bg-blue-50 hover:bg-blue-100 transition-all">
                        <div class="font-bold text-blue-900 mb-1 flex items-center gap-2"><i class="fas fa-users-rays"></i> Hire Module</div>
                        <p class="text-sm text-blue-700">Recruitment & hiring workflows</p>
                    </div>
                    <div class="p-4 rounded-xl border-2 border-orange-200 bg-orange-50 hover:bg-orange-100 transition-all">
                        <div class="font-bold text-orange-900 mb-1 flex items-center gap-2"><i class="fas fa-brain"></i> AI Module</div>
                        <p class="text-sm text-orange-700">AI insights & automation</p>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function recentLeadsTable(leads) {
    if (!leads.length) return empty("No website leads found.");
    return `
        <div class="table-wrap">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <th class="px-6 py-4">Name</th>
                        <th class="px-6 py-4">Email</th>
                        <th class="px-6 py-4">Company Size</th>
                        <th class="px-6 py-4">Date</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${leads.map(lead => {
                        const date = lead.timestamp?.seconds ? new Date(lead.timestamp.seconds * 1000) : new Date(lead.timestamp || 0);
                        return `
                            <tr class="hover:bg-slate-50 transition-colors">
                                <td class="px-6 py-4 font-bold text-slate-800">${escapeHtml(lead.name || "Anonymous")}</td>
                                <td class="px-6 py-4 text-xs font-semibold text-slate-600">${escapeHtml(lead.email || "")}</td>
                                <td class="px-6 py-4">${badge(lead.company_size || "Unknown", "soft")}</td>
                                <td class="px-6 py-4 text-xs font-medium text-slate-500">${formatDateTime(date)}</td>
                            </tr>
                        `;
                    }).join("")}
                </tbody>
            </table>
        </div>
    `;
}

function renderCompanies() {
    return `
        <div class="grid gap-8">
            <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl p-6 shadow-lg shadow-slate-200/40">
                <div class="flex justify-between items-start gap-4 mb-4">
                    <div>
                        <h3 class="text-lg font-black text-slate-800">Managed Companies</h3>
                        <p class="text-slate-500 text-sm font-medium">${state.companies.length} company records</p>
                    </div>
                </div>
                ${companyTable(state.companies)}
            </div>
        </div>
    `;
}

function renderUsers() {
    const totalUsers = state.users.length;
    const activeUsers = state.users.filter((u) => u.status === "active").length;
    const pendingInvites = state.users.filter(
        (u) => u.inviteStatus === "invited" || u.inviteStatus === "credentials_sent" || u.status === "invited"
    ).length;
    const adminUsers = state.users.filter((u) => u.role === "owner" || u.role === "admin").length;

    // Real-time filtering logic
    const filtered = state.users.filter((user) => {
        const search = (state.userSearch || "").toLowerCase().trim();
        const matchesSearch =
            !search ||
            (user.name && user.name.toLowerCase().includes(search)) ||
            (user.email && user.email.toLowerCase().includes(search));

        const companyFilter = state.userCompanyFilter || "";
        const matchesCompany = !companyFilter || user.companyId === companyFilter;

        const roleFilter = state.userRoleFilter || "";
        const matchesRole = !roleFilter || user.role === roleFilter;

        return matchesSearch && matchesCompany && matchesRole;
    });

    return `
        <div class="grid gap-8">
            <!-- User Stat Cards -->
            <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                ${metric("Total Users", totalUsers, "fa-users", "blue")}
                ${metric("Active Users", activeUsers, "fa-user-check", "emerald")}
                ${metric("Pending Setup", pendingInvites, "fa-clock", "amber")}
                ${metric("Admins & Owners", adminUsers, "fa-user-shield", "indigo")}
            </section>

            <!-- Main Users Panel -->
            <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl p-6 shadow-lg shadow-slate-200/40">
                <div class="flex flex-col gap-6">
                    <!-- Title & Header Section -->
                    <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-100 pb-5">
                        <div>
                            <h3 class="text-xl font-black text-slate-800">User Records</h3>
                            <p class="text-slate-500 text-sm font-medium">Manage member profiles, access roles, and status levels across all customer workspaces.</p>
                        </div>
                        <button id="btnOpenUserModalDirect" class="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-pink-500 text-slate-900 font-bold rounded-xl hover:shadow-lg hover:shadow-pink-500/20 hover:scale-[1.02] transition-all text-sm">
                            <i class="fas fa-user-plus"></i> Invite User
                        </button>
                    </div>

                    <!-- Search & Filter Controls -->
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div class="relative">
                            <span class="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                                <i class="fas fa-magnifying-glass text-sm"></i>
                            </span>
                            <input id="userSearch" type="search" placeholder="Search by name or email..." value="${escapeHtml(state.userSearch || "")}" class="w-full min-h-[42px] pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all text-sm" />
                        </div>
                        
                        <div>
                            <select id="userCompanyFilter" class="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all text-sm">
                                <option value="">All Companies</option>
                                ${state.companies.map((c) => `<option value="${c.id}" ${state.userCompanyFilter === c.id ? "selected" : ""}>${escapeHtml(c.companyName)}</option>`).join("")}
                            </select>
                        </div>

                        <div>
                            <select id="userRoleFilter" class="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all text-sm">
                                <option value="">All Roles</option>
                                ${Object.entries(getAllRoles())
            .map(
                ([key, role]) =>
                    `<option value="${key}" ${state.userRoleFilter === key ? "selected" : ""}>${escapeHtml(role.label)}</option>`
            )
            .join("")}
                            </select>
                        </div>
                    </div>
                </div>

                <!-- Users Table -->
                <div class="mt-4">
                    ${userTable(filtered)}
                </div>
            </div>
        </div>
    `;
}
function renderRoles() {
    const roles = Object.values(getAllRoles());
    const permissions = Object.values(PERMISSIONS);

    // Calculate metrics
    const totalRoles = roles.length;
    const totalPermissions = permissions.length;
    const assignedUsers = state.users.filter((u) => u.role).length;
    const adminsCount = state.users.filter((u) => u.role === "admin").length;

    return `
        <div class="space-y-8 animate-fade-in">
            <!-- Roles & Permissions Stat Cards -->
            <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                ${metric("System Roles", totalRoles, "fa-user-lock", "indigo")}
                ${metric("Ecosystem Scopes", totalPermissions, "fa-key", "blue")}
                ${metric("Assigned Users", assignedUsers, "fa-users-gear", "emerald")}
                ${metric("Admins", adminsCount, "fa-user-shield", "rose")}
            </section>

            <!-- RBAC Matrix -->
            <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl shadow-lg shadow-slate-200/40 overflow-hidden">
                <div class="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                    <div>
                        <h3 class="text-lg font-black text-slate-800">Ecosystem Permission Matrix</h3>
                        <p class="text-xs text-slate-500 font-medium">Cross-role capability mapping for the Work Cosmo Access & SaaS Suites</p>
                    </div>
                    <div class="flex gap-2">
                        ${roles.map((r) => badge(r.label, "info")).join("")}
                    </div>
                </div>
                <div class="table-wrap overflow-x-auto">
                    <table class="w-full text-left">
                        <thead>
                            <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                                <th class="px-6 py-4">Permission Scope</th>
                                ${roles.map((role) => `<th class="px-6 py-4 text-center">${role.label}</th>`).join("")}
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                            ${permissions
            .map(
                (perm) => `
                                <tr class="hover:bg-slate-50 transition-colors">
                                    <td class="px-6 py-4">
                                        <div class="font-bold text-slate-800">${perm.replace(/_/g, " ")}</div>
                                        <div class="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Module Capability</div>
                                    </td>
                                    ${roles
                        .map((role) => {
                            const has =
                                role.permissions.includes(perm) ||
                                role.permissions.includes("full_access");
                            return `
                                            <td class="px-6 py-4 text-center">
                                                <div class="flex justify-center">
                                                    <div class="w-7 h-7 rounded-lg flex items-center justify-center ${has
                                    ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                                    : "bg-slate-100 text-slate-300"
                                }">
                                                        <i class="fas ${has ? "fa-check" : "fa-minus text-[10px]"}"></i>
                                                    </div>
                                                </div>
                                            </td>
                                        `;
                        })
                        .join("")}
                                </tr>
                            `
            )
            .join("")}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Lower Action Row -->
            <div class="grid grid-cols-1 gap-8 items-start max-w-xl">
                <!-- Role Assignment -->
                <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl p-6 shadow-lg shadow-slate-200/40">
                    <div class="border-b border-slate-100 pb-4 mb-5">
                        <h3 class="text-lg font-black text-slate-800">Assign Member Role</h3>
                        <p class="text-slate-500 text-sm font-medium">Instantly change dynamic authorization groups and RBAC profiles</p>
                    </div>
                    
                    <form id="roleForm" class="space-y-6">
                        <div class="grid gap-1.5">
                            <label class="text-xs font-black text-slate-500 uppercase tracking-widest">Select User</label>
                            <select id="roleUser" class="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all text-sm" required>
                                <option value="">Select a member...</option>
                                ${state.users.map((user) => `<option value="${user.id}">${escapeHtml(user.name)} (${escapeHtml(user.email)})</option>`).join("")}
                            </select>
                            <div id="roleCurrentRoleContainer" class="hidden text-xs font-semibold text-slate-500 mt-1.5 flex items-center gap-1.5">
                                <span>Current Role:</span>
                                <span id="roleCurrentRoleBadge"></span>
                            </div>
                        </div>

                        <div class="grid gap-1.5">
                            <label class="text-xs font-black text-slate-500 uppercase tracking-widest">Target Role</label>
                            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                ${roles
            .map(
                (role) => `
                                    <label class="relative flex flex-col p-4 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer hover:border-pink-300 hover:bg-white hover:shadow-md transition-all has-[:checked]:border-pink-500 has-[:checked]:bg-white has-[:checked]:ring-4 has-[:checked]:ring-pink-500/10">
                                        <input type="radio" name="roleValue" value="${role.id}" class="sr-only" required>
                                        <span class="text-sm font-bold text-slate-800">${role.label}</span>
                                        <span class="text-[10px] text-slate-500 font-medium mt-1">${role.permissions.length} Scopes</span>
                                    </label>
                                `
            )
            .join("")}
                            </div>
                        </div>

                        <button class="w-full inline-flex items-center justify-center gap-2 px-5 py-3 font-bold rounded-xl bg-gradient-to-r from-blue-600 to-pink-500 text-slate-900 hover:scale-[1.02] hover:shadow-lg hover:shadow-pink-500/25 transition-all" type="submit">
                            <i class="fas fa-user-shield"></i> Update Permissions
                        </button>
                    </form>
                </div>
            </div>
        </div>
    `;
}

// billing view removed

function renderContacts() {
    const totalLeads = state.contactMessages.length;
    const newLeads = state.contactMessages.filter(m => m.status === 'new' || !m.status).length;
    const convertedLeads = state.contactMessages.filter(m => m.status === 'converted').length;

    const filtered = state.contactMessages.filter(lead => {
        const search = (state.contactSearch || "").toLowerCase().trim();
        const matchesSearch = !search || 
            (lead.name && lead.name.toLowerCase().includes(search)) || 
            (lead.email && lead.email.toLowerCase().includes(search));

        const statusFilter = state.contactStatusFilter || "";
        const leadStatus = lead.status || "new";
        const matchesStatus = !statusFilter || leadStatus === statusFilter;

        return matchesSearch && matchesStatus;
    }).sort((a, b) => {
        const dateA = a.timestamp?.seconds ? new Date(a.timestamp.seconds * 1000) : new Date(a.timestamp || 0);
        const dateB = b.timestamp?.seconds ? new Date(b.timestamp.seconds * 1000) : new Date(b.timestamp || 0);
        return dateB - dateA;
    });

    return `
        <div class="grid gap-8">
            <section class="grid grid-cols-1 md:grid-cols-3 gap-6">
                ${metric("Total Leads", totalLeads, "fa-address-book", "blue")}
                ${metric("New Leads", newLeads, "fa-star", "amber")}
                ${metric("Converted", convertedLeads, "fa-handshake", "emerald")}
            </section>

            <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl p-6 shadow-lg shadow-slate-200/40">
                <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-100 pb-5">
                    <div>
                        <h3 class="text-xl font-black text-slate-800">Website Leads</h3>
                        <p class="text-slate-500 text-sm font-medium">Contact form submissions from the public website.</p>
                    </div>
                    <div class="flex gap-3">
                        <div class="relative">
                            <span class="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                                <i class="fas fa-magnifying-glass text-sm"></i>
                            </span>
                            <input id="contactSearch" type="search" placeholder="Search leads..." value="${escapeHtml(state.contactSearch || "")}" class="w-full min-h-[42px] pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all text-sm" />
                        </div>
                        <select id="contactStatusFilter" class="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all text-sm">
                            <option value="">All Statuses</option>
                            <option value="new" ${state.contactStatusFilter === "new" ? "selected" : ""}>New</option>
                            <option value="contacted" ${state.contactStatusFilter === "contacted" ? "selected" : ""}>Contacted</option>
                            <option value="converted" ${state.contactStatusFilter === "converted" ? "selected" : ""}>Converted</option>
                            <option value="dismissed" ${state.contactStatusFilter === "dismissed" ? "selected" : ""}>Dismissed</option>
                        </select>
                    </div>
                </div>

                <div class="mt-4">
                    ${contactsTable(filtered)}
                </div>
            </div>
        </div>
    `;
}

function renderEmails() {
    const filtered = state.emails.filter((email) => {
        const search = state.emailSearch.toLowerCase().trim();
        if (!search) return true;
        return [email.emailAddress, email.purpose, email.assignedTo, email.companyId]
            .filter(Boolean)
            .some((value) => value.toLowerCase().includes(search));
    });

    return `
        <div class="grid gap-6">
            <section class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl p-6 shadow-lg shadow-slate-200/40">
                <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
                    <div>
                        <h3 class="text-xl font-black text-slate-900">Email Credentials</h3>
                        <p class="text-sm text-slate-500">Store and manage shared mailbox credentials used by your access portal.</p>
                    </div>
                    <div class="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                        <input id="emailSearch" type="search" placeholder="Search..." value="${escapeHtml(state.emailSearch)}" class="w-full sm:w-72 min-h-[42px] px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all" />
                        <button id="btnAddEmail" class="inline-flex items-center justify-center gap-2 px-4 py-2 bg-gradient-to-r from-blue-600 to-pink-500 text-slate-900 font-bold rounded-xl hover:shadow-lg hover:shadow-pink-500/20 transition-all"><i class="fas fa-plus"></i> Add Email</button>
                    </div>
                </div>
                ${emailTable(filtered)}
            </section>
        </div>
    `;
}

function emailTable(emails) {
    if (!emails.length) return empty("No email credentials found.");
    return `
        <div class="table-wrap overflow-x-auto">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <th class="px-6 py-4">Email Address</th>
                        <th class="px-6 py-4">Password</th>
                        <th class="px-6 py-4">Purpose</th>
                        <th class="px-6 py-4">Assigned To</th>
                        <th class="px-6 py-4">Actions</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${emails
            .map(
                (email) => `
                                <tr class="hover:bg-slate-50 transition-colors">
                                    <td class="px-6 py-4">
                                        <div class="font-bold text-slate-800">${escapeHtml(email.emailAddress)}</div>
                                        <div class="text-[10px] text-slate-500 font-medium">${escapeHtml(email.companyId || "Global")}</div>
                                    </td>
                                    <td class="px-6 py-4">
                                        <div class="inline-flex items-center gap-3">
                                            <span id="pwd-${email.id}" class="font-mono text-[13px] text-slate-700">${escapeHtml(email.password ? "•".repeat(10) : "")}</span>
                                            <button class="text-slate-500 hover:text-slate-900" type="button" data-email-action="toggle-visibility" data-email-id="${email.id}" title="Show/Hide password"><i class="fas fa-eye"></i></button>
                                            <button class="text-slate-500 hover:text-slate-900" type="button" data-email-action="copy-password" data-email-id="${email.id}" title="Copy password"><i class="fas fa-copy"></i></button>
                                        </div>
                                    </td>
                                    <td class="px-6 py-4">${badge(email.purpose || "General", "soft")}</td>
                                    <td class="px-6 py-4">${escapeHtml(email.assignedTo || "Unassigned")}</td>
                                    <td class="px-6 py-4">${recordActions("emails", email.id)}</td>
                                </tr>
                            `
            )
            .join("")}
                </tbody>
            </table>
        </div>
    `;
}

function renderEmailModalPayload(email = {}) {
    const now = new Date().toISOString();
    return `
        <div class="grid gap-1.5">
            <label class="text-sm font-bold text-slate-700">Email Address</label>
            <input id="emailAddress" type="email" required value="${escapeHtml(email.emailAddress || "")}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
        </div>
        <div class="grid gap-1.5">
            <label class="text-sm font-bold text-slate-700">Password</label>
            <input id="password" type="text" required value="${escapeHtml(email.password || "")}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
        </div>
        <div class="grid gap-1.5">
            <label class="text-sm font-bold text-slate-700">Purpose</label>
            <input id="purpose" value="${escapeHtml(email.purpose || "")}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
        </div>
        <div class="grid gap-1.5">
            <label class="text-sm font-bold text-slate-700">Assigned To</label>
            <input id="assignedTo" value="${escapeHtml(email.assignedTo || "")}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
        </div>
        <div class="grid gap-1.5">
            <label class="text-sm font-bold text-slate-700">Company ID</label>
            <input id="companyId" value="${escapeHtml(email.companyId || "")}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
        </div>
        <input type="hidden" id="createdAt" value="${escapeHtml(email.createdAt || now)}" />
    `;
}

function renderModules() {
    const company = selectedCompany();
    const subscription = selectedSubscription(company);
    const user = state.session.user;

    return `
        <div class="grid">
            <section class="panel">
                <div class="table-head">
                    <div>
                        <h3>Current Access Evaluation</h3>
                        <p class="muted">Reusable helper output for <code>hasPermission()</code>, <code>hasFeature()</code>, and module gates.</p>
                    </div>
                </div>
                <div class="grid three">
                    ${Object.values(FEATURES)
            .map(
                (feature) => `
                        <div class="panel">
                            <h3>${feature.label}</h3>
                            <p class="muted">${feature.description}</p>
                            ${badge(hasFeature(company, subscription, feature.key) ? "Plan enabled" : "Plan blocked", hasFeature(company, subscription, feature.key) ? "success" : "danger")}
                            ${badge(canAccessModule(user, company, subscription, feature.key) ? "Role allowed" : "Role blocked", canAccessModule(user, company, subscription, feature.key) ? "success" : "warning")}
                        </div>
                    `
            )
            .join("")}
                </div>
            </section>
            <section class="panel">
                <h3>Permission Probe</h3>
                <p class="muted">Active user: ${escapeHtml(user?.name || "Unknown")} - role: ${escapeHtml(user?.role || "none")}</p>
                <div>${Object.values(PERMISSIONS)
            .map((permission) =>
                badge(
                    `${permission}: ${hasPermission(user, permission) ? "yes" : "no"}`,
                    hasPermission(user, permission) ? "success" : "soft"
                )
            )
            .join("")}</div>
            </section>
        </div>
    `;
}

function renderArchitecture() {
    return `
        <div class="grid">
            <section class="hero">
                <div>
                    <p class="eyebrow">Login access flow</p>
                    <h2>Payment request first, owner activation second.</h2>
                    <p class="muted">Buyers pay on the public site. You confirm payment here, then customers use <code>app.workcosmo.in</code> after their access pass is active.</p>
                </div>
                <div class="domain-strip">
                    ${domainItem("1. Firebase Auth", "Verify signed-in user")}
                    ${domainItem("2. /platformAdmins/{uid}", "Your private owner access to all tenants")}
                    ${domainItem("3. /purchaseRequests/{id}", "Paid buyer request awaiting owner confirmation")}
                    ${domainItem("4. /users/{uid}", "Customer app login profile")}
                    ${domainItem("5. /companies/{companyId}", "Tenant status and plan")}
                    ${domainItem("6. /subscriptions/{id}", "Status, expiry, grace, suspension")}
                </div>
            </section>
            <section class="grid two">
                <div class="panel">
                    <h3>Firestore Collections</h3>
                    <div class="domain-strip">
                        ${domainItem("/platformAdmins/{uid}", "owner-only admin access for this panel")}
                        ${domainItem("/purchaseRequests/{id}", "buyer, company, Razorpay ids, payment and provisioning status")}
                        ${domainItem("/accessPasses/{id}", "final company, plan, modules, owner, and app login handoff")}
                        ${domainItem("/companies/{companyId}", "companyName, ownerId, subscriptionId, plan, maxUsers, status, features, modulesEnabled")}
                        ${domainItem("/users/{userId}", "companyId, name, email, role, status, inviteStatus")}
                        ${domainItem("/subscriptions/{subscriptionId}", "plan, maxUsers, status, dates, Razorpay ids, custom limits")}
                        ${domainItem("/roles/{roleId}", "companyId, label, permissions, status")}
                        ${domainItem("/permissions/{permissionId}", "key, module, description")}
                    </div>
                </div>
                <div class="panel">
                    <h3>Production Notes</h3>
                    <div class="domain-strip">
                        ${domainItem("Tenant isolation", "All RMS reads and writes include companyId equality checks.")}
                        ${domainItem("Optimized queries", "Use companyId + createdAt indexes for users, jobs, candidates, and logs.")}
                        ${domainItem("Credential flow", "You create Auth users, add /users profiles, and send app link plus credentials.")}
                        ${domainItem("Webhook sync", "Existing Razorpay webhook updates /subscriptions.")}
                        ${domainItem("Suspension", "Failed payment enters grace, then suspended after gracePeriodDays.")}
                    </div>
                </div>
            </section>
        </div>
    `;
}

function renderTickets() {
    const allTickets = state.supportTickets || [];
    const statusFilter = state.ticketStatusFilter || "";
    const search = (state.ticketSearch || "").toLowerCase();

    let filtered = allTickets;
    if (statusFilter) filtered = filtered.filter(t => t.status === statusFilter);
    if (search) filtered = filtered.filter(t =>
        (t.subject || "").toLowerCase().includes(search) ||
        (t.submittedBy?.name || "").toLowerCase().includes(search) ||
        (t.submittedBy?.email || "").toLowerCase().includes(search) ||
        (t.companyId || "").toLowerCase().includes(search)
    );

    const openCount = allTickets.filter(t => t.status === "Open").length;
    const inProgressCount = allTickets.filter(t => t.status === "In Progress").length;
    const resolvedCount = allTickets.filter(t => t.status === "Resolved").length;

    return `
        <div class="space-y-8 animate-fade-in">
            <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                ${metric("Total Tickets", allTickets.length, "fa-ticket", "indigo", "All submissions")}
                ${metric("Open", openCount, "fa-circle-exclamation", "rose", "Awaiting action")}
                ${metric("In Progress", inProgressCount, "fa-spinner", "amber", "Being resolved")}
                ${metric("Resolved", resolvedCount, "fa-circle-check", "emerald", "Completed")}
            </section>

            <div class="bg-white/90 backdrop-blur-lg border border-slate-200 rounded-3xl shadow-lg shadow-slate-200/40 overflow-hidden">
                <div class="p-6 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-50/50">
                    <div>
                        <h3 class="text-lg font-black text-slate-800">Support Ticket Queue</h3>
                        <p class="text-xs text-slate-500 font-medium">Manage tickets raised by workspace users</p>
                    </div>
                    <div class="flex items-center gap-3 flex-wrap">
                        <input id="ticketSearch" type="text" placeholder="Search tickets..." value="${escapeHtml(state.ticketSearch)}" class="min-h-[38px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all w-48">
                        <select id="ticketStatusFilter" class="min-h-[38px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-blue-500 transition-all">
                            <option value="">All Status</option>
                            <option value="Open" ${statusFilter === "Open" ? "selected" : ""}>Open</option>
                            <option value="In Progress" ${statusFilter === "In Progress" ? "selected" : ""}>In Progress</option>
                            <option value="Resolved" ${statusFilter === "Resolved" ? "selected" : ""}>Resolved</option>
                        </select>
                    </div>
                </div>

                ${filtered.length === 0
                    ? `<div class="p-12 text-center"><p class="text-slate-400 font-bold">No tickets found.</p></div>`
                    : `<div class="table-wrap overflow-x-auto">
                        <table class="w-full text-left">
                            <thead>
                                <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                                    <th class="px-6 py-4">Subject</th>
                                    <th class="px-6 py-4">Submitted By</th>
                                    <th class="px-6 py-4">Company</th>
                                    <th class="px-6 py-4">Status</th>
                                    <th class="px-6 py-4">Date</th>
                                    <th class="px-6 py-4">Actions</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-100">
                                ${filtered.map(ticket => {
                                    const statusColors = {
                                        "Open": "bg-red-50 text-red-700 border-red-200",
                                        "In Progress": "bg-amber-50 text-amber-700 border-amber-200",
                                        "Resolved": "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    };
                                    const badgeClass = statusColors[ticket.status] || statusColors["Open"];
                                    const date = ticket.createdAt?.seconds ? new Date(ticket.createdAt.seconds * 1000) : new Date(ticket.createdAt || 0);
                                    return `
                                        <tr class="hover:bg-slate-50 transition-colors">
                                            <td class="px-6 py-4">
                                                <div class="font-bold text-slate-800 text-sm">${escapeHtml(ticket.subject || "No Subject")}</div>
                                                <div class="text-xs text-slate-500 mt-1 truncate max-w-xs">${escapeHtml((ticket.description || "").slice(0, 80))}${(ticket.description || "").length > 80 ? "..." : ""}</div>
                                            </td>
                                            <td class="px-6 py-4">
                                                <div class="font-bold text-slate-700 text-sm">${escapeHtml(ticket.submittedBy?.name || "Unknown")}</div>
                                                <div class="text-xs text-slate-400">${escapeHtml(ticket.submittedBy?.email || "")}</div>
                                            </td>
                                            <td class="px-6 py-4 text-xs font-semibold text-slate-600">${escapeHtml(ticket.companyId || "N/A")}</td>
                                            <td class="px-6 py-4">
                                                <select class="ticket-status-selector px-2 py-1 text-xs font-bold rounded-lg border ${badgeClass} outline-none cursor-pointer" data-ticket-id="${ticket.id}">
                                                    <option value="Open" ${ticket.status === "Open" ? "selected" : ""}>Open</option>
                                                    <option value="In Progress" ${ticket.status === "In Progress" ? "selected" : ""}>In Progress</option>
                                                    <option value="Resolved" ${ticket.status === "Resolved" ? "selected" : ""}>Resolved</option>
                                                </select>
                                            </td>
                                            <td class="px-6 py-4 text-xs font-medium text-slate-500">${formatDateTime(date)}</td>
                                            <td class="px-6 py-4">
                                                <button class="text-xs font-bold text-red-500 hover:text-red-700 transition-colors" data-delete-ticket="${ticket.id}" title="Delete ticket">
                                                    <i class="fas fa-trash-can"></i>
                                                </button>
                                            </td>
                                        </tr>
                                    `;
                                }).join("")}
                            </tbody>
                        </table>
                    </div>`
                }
            </div>
        </div>
    `;
}

function bindShellEvents() {
    document.querySelectorAll("[data-view]").forEach((button) => {
        button.addEventListener("click", () => {
            state.view = button.dataset.view;
            renderShell();
        });
    });

    document.getElementById("logoutButton")?.addEventListener("click", logout);
    document.getElementById("refreshButton")?.addEventListener("click", async () => {
        await loadData();
        renderShell();
        toast("Data refreshed.");
    });
    document.getElementById("primaryAction")?.addEventListener("click", () => {
        switch (state.view) {
            case "companies":
                showCompanyModal();
                break;
            case "users":
                showUserModal();
                break;
            case "roles":
                showRoleModal();
                break;
            case "emails":
                showEmailModal();
                break;
            default:
                break;
        }
    });
}

function bindViewEvents() {
    // Setup Modal Triggers
    document.getElementById("btnOpenCompanyModal")?.addEventListener("click", showCompanyModal);
    document.getElementById("btnOpenUserModal")?.addEventListener("click", showUserModal);
    document.getElementById("btnOpenRoleModal")?.addEventListener("click", showRoleModal);
    document.getElementById("btnAddEmail")?.addEventListener("click", () => showEmailModal());
    document.getElementById("emailSearch")?.addEventListener("input", (event) => {
        state.emailSearch = event.target.value || "";
        renderShell();
        const input = document.getElementById("emailSearch");
        if (input) {
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        }
    });

    // Billing view removed

    // Contacts View Interactions
    document.getElementById("contactSearch")?.addEventListener("input", (event) => {
        state.contactSearch = event.target.value || "";
        renderShell();
        const input = document.getElementById("contactSearch");
        if (input) {
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        }
    });
    document.getElementById("contactStatusFilter")?.addEventListener("change", (event) => {
        state.contactStatusFilter = event.target.value || "";
        renderShell();
    });
    document.querySelectorAll(".contact-status-selector").forEach((select) => {
        select.addEventListener("change", async (event) => {
            const id = event.target.dataset.contactId;
            const newStatus = event.target.value;
            try {
                await updateRecord("contact_messages", id, { status: newStatus });
                toast("Contact status updated");
                await loadData();
                renderShell();
            } catch (error) {
                toast("Failed to update status", true);
            }
        });
    });

    // Users View Interactions
    document.getElementById("btnOpenUserModalDirect")?.addEventListener("click", showUserModal);
    document.getElementById("userSearch")?.addEventListener("input", (event) => {
        state.userSearch = event.target.value || "";
        renderShell();
        const input = document.getElementById("userSearch");
        if (input) {
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        }
    });
    document.getElementById("userCompanyFilter")?.addEventListener("change", (event) => {
        state.userCompanyFilter = event.target.value || "";
        renderShell();
    });
    document.getElementById("userRoleFilter")?.addEventListener("change", (event) => {
        state.userRoleFilter = event.target.value || "";
        renderShell();
    });

    // Roles View Interactions
    document.getElementById("roleUser")?.addEventListener("change", (event) => {
        const userId = event.target.value;
        const container = document.getElementById("roleCurrentRoleContainer");
        const badgeSpan = document.getElementById("roleCurrentRoleBadge");
        if (userId && container && badgeSpan) {
            const user = state.users.find((u) => u.id === userId);
            if (user) {
                const roleLabel = getAllRoles()[user.role]?.label || user.role || "None";
                badgeSpan.innerHTML = badge(roleLabel, "info");
                container.classList.remove("hidden");
            } else {
                container.classList.add("hidden");
            }
        } else if (container) {
            container.classList.add("hidden");
        }
    });
    document.getElementById("roleForm")?.addEventListener("submit", handleAssignRole);

    const companyNameInput = document.getElementById("companyName");
    const companySubdomainInput = document.getElementById("companySubdomain");
    if (companyNameInput && companySubdomainInput && !companySubdomainInput.value) {
        companyNameInput.addEventListener("input", () => {
            companySubdomainInput.value = getClientId(companyNameInput.value);
        });
    }

    document.querySelectorAll("[data-provision-request]").forEach((button) => {
        button.addEventListener("click", () => handleProvisionRequest(button.dataset.provisionRequest));
    });

    document.querySelectorAll("[data-email-action]").forEach((button) => {
        button.addEventListener("click", () => handleEmailAction(button));
    });

    document.querySelectorAll("[data-record-action]").forEach((button) => {
        button.addEventListener("click", () => handleRecordAction(button));
    });

    // AI Credits adjustment buttons
    document.querySelectorAll("[data-adjust-credits]").forEach((button) => {
        button.addEventListener("click", () => showAiCreditsModal(button.dataset.adjustCredits));
    });

    // AI Credits adjustment history buttons
    document.querySelectorAll("[data-view-credit-logs]").forEach((button) => {
        button.addEventListener("click", () => showAiCreditsHistoryModal(button.dataset.viewCreditLogs));
    });

    // Tickets View Interactions
    document.getElementById("ticketSearch")?.addEventListener("input", (event) => {
        state.ticketSearch = event.target.value || "";
        renderShell();
        const input = document.getElementById("ticketSearch");
        if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    });
    document.getElementById("ticketStatusFilter")?.addEventListener("change", (event) => {
        state.ticketStatusFilter = event.target.value || "";
        renderShell();
    });
    document.querySelectorAll(".ticket-status-selector").forEach((select) => {
        select.addEventListener("change", async (event) => {
            const id = event.target.dataset.ticketId;
            const newStatus = event.target.value;
            try {
                await updateRecord("supportTickets", id, { status: newStatus });
                toast("Ticket status updated");
                await loadData();
                renderShell();
            } catch (error) {
                toast("Failed to update ticket status", true);
            }
        });
    });
    document.querySelectorAll("[data-delete-ticket]").forEach((button) => {
        button.addEventListener("click", async () => {
            const id = button.dataset.deleteTicket;
            if (!confirm("Delete this ticket permanently?")) return;
            try {
                await deleteRecord("supportTickets", id);
                toast("Ticket deleted");
                await loadData();
                renderShell();
            } catch (error) {
                toast("Failed to delete ticket", true);
            }
        });
    });
}

function showEmailModal(email = {}) {
    openModal({
        title: email.id ? "Edit Email Credential" : "Add Email Credential",
        submitLabel: email ? "Save Email" : "Create Email",
        content: renderEmailModalPayload(email),
        onSubmit: async (_e, _form, close) => {
            const payload = {
                emailAddress: document.getElementById("emailAddress").value.trim(),
                password: document.getElementById("password").value.trim(),
                purpose: document.getElementById("purpose").value.trim(),
                assignedTo: document.getElementById("assignedTo").value.trim(),
                companyId: document.getElementById("companyId").value.trim() || "",
                createdAt: document.getElementById("createdAt").value
            };

            if (!payload.emailAddress || !payload.password) {
                toast("Email address and password are required.", true);
                return;
            }

            if (email?.id) {
                await updateRecord("emails", email.id, payload);
                toast("Email updated.");
            } else {
                await createRecord("emails", payload);
                toast("Email created.");
            }

            await loadData();
            renderShell();
            close();
        }
    });
}

function handleEmailAction(button) {
    const action = button.dataset.emailAction;
    const id = button.dataset.emailId;
    const email = state.emails.find((item) => item.id === id);
    if (!email) {
        toast("Email record not found.", true);
        return;
    }

    if (action === "copy-password") {
        navigator.clipboard?.writeText(email.password || "");
        toast("Password copied to clipboard.");
        return;
    }

    if (action === "toggle-visibility") {
        const passwordField = document.getElementById(`pwd-${id}`);
        if (!passwordField) return;
        const currentlyMasked = passwordField.textContent.includes("•");
        passwordField.textContent = currentlyMasked ? email.password || "" : "•".repeat(10);
        return;
    }
}

function slugify(text) {
    return text
        .toString()
        .toLowerCase()
        .trim()
        .replace(/\s+/g, "-") // Replace spaces with -
        .replace(/[^\w\-]+/g, "") // Remove all non-word chars
        .replace(/\-\-+/g, "-") // Replace multiple - with single -
        .replace(/^-+/, "") // Trim - from start
        .replace(/-+$/, ""); // Trim - from end
}

function getClientId(value) {
    return slugify(value || "");
}

async function handleProvisionRequest(requestId) {
    const request = state.purchaseRequests.find((item) => item.id === requestId);
    if (!request) {
        toast("Purchase request not found.", true);
        return;
    }

    // 1. Prompt for customized subdomain slug
    const suggestedSlug = getClientId(request.companyName);
    const companySlug = getClientId(
        prompt(
            "Confirm Client ID / Subdomain for this Company:\n(e.g., entering 'brawn' will create brawn.workcosmo.in/app)",
            suggestedSlug
        )
    );
    if (!companySlug) {
        toast("Provisioning cancelled.", true);
        return;
    }

    // 2. Provision Firebase Auth Account automatically via API
    let provisioned;
    try {
        toast("Provisioning secure login credentials...", false);
        provisioned = await provisionAccountAutomated({
            email: request.buyerEmail,
            name: request.buyerName,
            companyId: companySlug,
            companyName: request.companyName
        });
    } catch (authError) {
        console.error("Auth Creation Error:", authError);
        toast("Failed to create Auth user: " + authError.message, true);
        return;
    }
    const firebaseUser = { uid: provisioned.uid, email: provisioned.email };

    // 3. Update subscription record fields first so resolver gets correct tier configuration
    await updateRecord("subscriptions", request.id, {
        customerName: request.buyerName,
        customerEmail: request.buyerEmail,
        plan: request.plan,
        status: "active",
        provisioningStatus: "completed",
        updatedAt: new Date().toISOString()
    });

    const subscription = await getRecord("subscriptions", request.id);

    // 4. Provision Company Workspace with Slugified companyId
    toast("Provisioning workspace...", false);
    const companyId = await createCompanyWorkspace(subscription, {
        companyId: companySlug,
        companyName: request.companyName,
        ownerId: firebaseUser.uid,
        ownerName: request.buyerName,
        ownerEmail: request.buyerEmail
    });

    // 5. Create Access Pass record
    const accessPassId = await createRecord("accessPasses", {
        purchaseRequestId: request.id,
        subscriptionId: request.id,
        companyId,
        ownerId: firebaseUser.uid,
        ownerEmail: request.buyerEmail,
        ownerName: request.buyerName,
        companyName: request.companyName,
        plan: request.plan,
        planName: planName(request.plan),
        maxUsers: resolvePlanLimits(subscription).maxUsers,
        features: resolvePlanLimits(subscription).features,
        appUrl: `https://space.workcosmo.in`,
        hireUrl: `https://hire.workcosmo.in/${companySlug}`,
        status: "active",
        activatedAt: new Date().toISOString(),
        activatedBy: state.session.user?.email || "owner"
    });

    await loadData();
    renderShell();

    // 6. Copy details to clipboard and show immersive alert
    const credentialsText = `Space URL: https://space.workcosmo.in\nClient ID: ${companySlug}\nHire URL: https://hire.workcosmo.in/${companySlug}\nAdmin Email: ${request.buyerEmail}\nDefault Password: ${tempPassword}`;
    navigator.clipboard?.writeText(credentialsText);
    alert(
        `🎉 Workspace Provisioned Successfully!\n\nCredentials have been COPIED to your clipboard:\n\n${credentialsText}\n\nYou can now paste this directly into an email to your client.`
    );
}

// Legacy inline form handlers removed: creation flows now use modal dialogs
// (handleCreateSubscription, _handleCreateCompanyOld, _handleInviteUserOld)

async function handleAssignRole(event) {
    event.preventDefault();
    const userId = document.getElementById("roleUser").value;
    const roleInput = document.querySelector('#roleForm input[name="roleValue"]:checked');
    if (!userId || !roleInput) {
        toast("Please select a user and a target role.", true);
        return;
    }
    const role = roleInput.value;
    await assignRole(userId, role);
    await loadData();
    renderShell();
    toast("Role assigned successfully.");
}

async function handleSubscriptionAction(button) {
    const id = button.dataset.subId;
    const action = button.dataset.subAction;
    const plan = button.dataset.plan;

    if (action === "upgrade") await upgradePlan(id, plan);
    if (action === "downgrade") await scheduleDowngrade(id, plan);
    if (action === "cancel") await cancelSubscription(id);
    if (action === "suspend") await updateRecord("subscriptions", id, { status: "suspended" });

    await loadData();
    renderShell();
    toast(`Subscription ${action} saved.`);
}

function openRecordModal(title, contentText, isReadOnly, onSave) {
    const existing = document.getElementById("custom-modal");
    if (existing) existing.remove();

    let data = {};
    try {
        data = JSON.parse(contentText);
    } catch (e) {
        data = { content: contentText };
    }

    const generateFormFields = (obj, prefix = "") => {
        let html = "";
        for (const [key, value] of Object.entries(obj)) {
            const fieldId = `field-${prefix}${key}`;
            const fieldLabel = key.replace(/([A-Z])/g, " $1").trim();

            if (value === null) {
                html += `
                    <div class="mb-3">
                        <label class="block text-xs font-bold text-slate-500 mb-1">${escapeHtml(fieldLabel)}</label>
                        <input type="text" id="${fieldId}" value="null" ${isReadOnly ? "disabled" : ""} class="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 text-xs focus:border-blue-500 outline-none transition-colors" />
                    </div>
                `;
            } else if (typeof value === "boolean") {
                html += `
                    <div class="mb-3">
                        <label class="block text-xs font-bold text-slate-500 mb-1">${escapeHtml(fieldLabel)}</label>
                        <select id="${fieldId}" ${isReadOnly ? "disabled" : ""} class="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 text-xs focus:border-blue-500 outline-none transition-colors">
                            <option value="true" ${value === true ? "selected" : ""}>True</option>
                            <option value="false" ${value === false ? "selected" : ""}>False</option>
                        </select>
                    </div>
                `;
            } else if (typeof value === "number") {
                html += `
                    <div class="mb-3">
                        <label class="block text-xs font-bold text-slate-500 mb-1">${escapeHtml(fieldLabel)}</label>
                        <input type="number" id="${fieldId}" value="${value}" ${isReadOnly ? "disabled" : ""} class="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 text-xs focus:border-blue-500 outline-none transition-colors" />
                    </div>
                `;
            } else if (Array.isArray(value)) {
                html += `
                    <div class="mb-3">
                        <label class="block text-xs font-bold text-slate-500 mb-1">${escapeHtml(fieldLabel)}</label>
                        <textarea id="${fieldId}" ${isReadOnly ? "disabled" : ""} class="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 text-xs font-mono focus:border-blue-500 outline-none transition-colors resize-none h-16">${JSON.stringify(value, null, 2)}</textarea>
                    </div>
                `;
            } else if (typeof value === "object" && value !== null) {
                html += `
                    <div class="mb-3 p-2 bg-slate-100/50 border border-slate-200 rounded-lg">
                        <label class="block text-xs font-bold text-slate-700 mb-2">${escapeHtml(fieldLabel)}</label>
                        <div class="ml-1">
                            ${generateFormFields(value, `${prefix}${key}-`)}
                        </div>
                    </div>
                `;
            } else {
                html += `
                    <div class="mb-3">
                        <label class="block text-xs font-bold text-slate-500 mb-1">${escapeHtml(fieldLabel)}</label>
                        <input type="text" id="${fieldId}" value="${escapeHtml(String(value))}" ${isReadOnly ? "disabled" : ""} class="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 text-xs focus:border-blue-500 outline-none transition-colors" />
                    </div>
                `;
            }
        }
        return html;
    };

    const generateDisplayFields = (obj, prefix = "") => {
        let html = "";
        for (const [key, value] of Object.entries(obj)) {
            const fieldLabel = key.replace(/([A-Z])/g, " $1").trim();

            if (value === null) {
                html += `
                    <div class="grid gap-1 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="text-[10px] uppercase tracking-widest text-slate-500">${escapeHtml(fieldLabel)}</div>
                        <div class="text-sm text-slate-800">null</div>
                    </div>
                `;
            } else if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
                const displayValue = typeof value === "boolean" ? String(value) : value;
                html += `
                    <div class="grid gap-1 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="text-[10px] uppercase tracking-widest text-slate-500">${escapeHtml(fieldLabel)}</div>
                        <div class="text-sm text-slate-800 font-mono break-all">${escapeHtml(String(displayValue))}</div>
                    </div>
                `;
            } else if (Array.isArray(value)) {
                html += `
                    <div class="grid gap-1 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="text-[10px] uppercase tracking-widest text-slate-500">${escapeHtml(fieldLabel)}</div>
                        <pre class="text-sm text-slate-800 font-mono whitespace-pre-wrap break-words">${escapeHtml(JSON.stringify(value, null, 2))}</pre>
                    </div>
                `;
            } else if (typeof value === "object") {
                html += `
                    <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="text-[10px] uppercase tracking-widest text-slate-500 mb-2">${escapeHtml(fieldLabel)}</div>
                        <div class="grid gap-2">${generateDisplayFields(value, `${prefix}${key}-`)}</div>
                    </div>
                `;
            }
        }
        return html;
    };

    const modal = document.createElement("div");
    modal.id = "custom-modal";
    modal.className =
        "fixed inset-0 z-[100] flex items-center justify-center bg-white/40 backdrop-blur-sm p-4 animate-fade-in";
    modal.innerHTML = `
        <div class="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[70vh]">
            <div class="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-100/50 flex-shrink-0">
                <h3 class="text-base font-bold text-slate-900 truncate">${escapeHtml(title)}</h3>
                <button id="modal-close" class="text-slate-500 hover:text-slate-900 transition-colors flex-shrink-0 ml-4"><i class="fas fa-times"></i></button>
            </div>
            <div class="px-5 py-4 overflow-y-auto flex-1 min-h-0">
                ${isReadOnly ? `<div class="space-y-3">${generateDisplayFields(data)}</div>` : `<form id="modal-form" class="space-y-3">${generateFormFields(data)}</form>`}
            </div>
            <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2 flex-shrink-0">
                <button id="modal-cancel" class="px-3 py-2 rounded-lg bg-slate-100/50 hover:bg-white/10 text-slate-900 text-xs font-bold transition-all">Close</button>
                ${isReadOnly ? "" : `<button id="modal-save" type="button" class="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-slate-900 text-xs font-bold shadow-lg shadow-blue-500/20 transition-all">Save</button>`}
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const close = () => modal.remove();
    document.getElementById("modal-close").addEventListener("click", close);
    document.getElementById("modal-cancel").addEventListener("click", close);

    if (!isReadOnly) {
        document.getElementById("modal-save").addEventListener("click", () => {
            const formData = {};
            const form = document.getElementById("modal-form");
            const inputs = form.querySelectorAll("input, select, textarea");

            inputs.forEach((input) => {
                const fieldId = input.id;
                if (!fieldId) return;

                const path = fieldId.replace("field-", "").split("-");
                let current = formData;

                for (let i = 0; i < path.length - 1; i++) {
                    if (!current[path[i]]) current[path[i]] = {};
                    current = current[path[i]];
                }

                const key = path[path.length - 1];
                let value = input.value;

                if (input.tagName === "SELECT") {
                    value = value === "true" ? true : value === "false" ? false : value;
                } else if (input.type === "number") {
                    value = isNaN(Number(value)) ? value : Number(value);
                } else if (input.tagName === "TEXTAREA" && input.value.trim().startsWith("[")) {
                    try {
                        value = JSON.parse(input.value);
                    } catch (e) {
                        value = input.value;
                    }
                }

                current[key] = value;
            });

            const result = Object.keys(formData).length === 0 ? contentText : JSON.stringify(formData, null, 2);
            onSave(result);
            close();
        });
    }
}

async function handleRecordAction(button) {
    const action = button.dataset.recordAction;
    const collectionName = button.dataset.collection;
    const id = button.dataset.recordId;
    const record = findRecord(collectionName, id);

    if (!record) {
        toast("Record not found.", true);
        return;
    }
    if (action === "view") {
        openRecordModal(`View ${collectionName}/${id}`, JSON.stringify(record, null, 2), true);
        return;
    }

    if (action === "pdf") {
        // PDF/export action removed for billing
    }

    if (action === "edit") {
        if (collectionName === "emails") {
            showEmailModal(record);
            return;
        }
        if (collectionName === "companies") {
            showEditCompanyModal(record);
            return;
        }

        const editableRecord = { ...record };
        delete editableRecord.id;
        delete editableRecord.createdAt;
        delete editableRecord.updatedAt;

        openRecordModal(
            `Edit ${collectionName}/${id}`,
            JSON.stringify(editableRecord, null, 2),
            false,
            async (input) => {
                if (!input) return;
                try {
                    const payload = JSON.parse(input);
                    await updateRecord(collectionName, id, payload);
                    await loadData();
                    renderShell();
                    toast("Record updated.");
                } catch (error) {
                    toast(`Edit failed: ${error.message}`, true);
                }
            }
        );
        return;
    }

    if (action === "delete") {
        const confirmed = confirm(`Delete ${collectionName}/${id}? This cannot be undone.`);
        if (!confirmed) return;

        try {
            await deleteRecord(collectionName, id);
            await loadData();
            renderShell();
            toast("Record deleted.");
        } catch (error) {
            toast(`Delete failed: ${error.message}`, true);
        }
    }
}

function findRecord(collectionName, id) {
    const collections = {
        subscriptions: state.subscriptions,
        companies: state.companies,
        users: state.users,
        roles: state.roles,
        permissions: state.permissions,
        accessPasses: state.accessPasses,
        purchaseRequests: state.purchaseRequests,
        emails: state.emails,
        // billingRecords removed
    };
    return collections[collectionName]?.find((item) => item.id === id);
}

function purchaseRequestTable(requests, compact = false) {
    if (!requests.length) return empty("No purchase requests in this queue.");
    return `
        <div class="table-wrap overflow-x-auto">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <th class="px-6 py-4">Buyer</th>
                        <th class="px-6 py-4">Plan</th>
                        <th class="px-6 py-4">Status</th>
                        <th class="px-6 py-4">Provisioning</th>
                        ${compact ? "" : '<th class="px-6 py-4">Action</th>'}
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${requests
            .map((request) => {
                const completed = request.provisioningStatus === "completed";
                return `
                            <tr class="hover:bg-slate-50 transition-colors">
                                <td class="px-6 py-4">
                                    <div class="font-bold text-slate-800">${escapeHtml(request.companyName || request.buyerName || "Unknown buyer")}</div>
                                    <div class="text-[10px] text-slate-500 font-medium">${escapeHtml(request.buyerEmail || "")}</div>
                                </td>
                                <td class="px-6 py-4">
                                    ${badge(planName(request.plan), "info")}
                                    <div class="text-[10px] text-slate-500 mt-1">${request.maxUsers || resolvePlanLimits(request).maxUsers} users</div>
                                </td>
                                <td class="px-6 py-4">
                                    ${badge(request.status || "pending", statusTone(request.status))}
                                    <div class="text-[10px] text-slate-500 mt-1">${formatDateTime(request.updatedAt || request.createdAt)}</div>
                                </td>
                                <td class="px-6 py-4">${badge(request.provisioningStatus || "idle", completed ? "success" : "warning")}</td>
                                ${compact
                        ? ""
                        : `
                                    <td class="px-6 py-4">
                                        <button class="px-4 py-2 rounded-xl bg-blue-600 text-slate-900 text-xs font-bold shadow-lg shadow-blue-500/20 hover:scale-105 transition-all disabled:opacity-50 disabled:scale-100" data-provision-request="${request.id}" ${completed ? "disabled" : ""}>
                                            Activate
                                        </button>
                                    </td>
                                `
                    }
                            </tr>
                        `;
            })
            .join("")}
                </tbody>
            </table>
        </div>
    `;
}

function companyTable(companies) {
    if (!companies.length) return empty("No companies provisioned yet.");
    return `
        <div class="table-wrap">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <th class="px-6 py-4">Company</th>
                        <th class="px-6 py-4">Pricing & Cycle</th>
                        <th class="px-6 py-4">Status</th>
                        <th class="px-6 py-4">Modules</th>
                        <th class="px-6 py-4">Users</th>
                        <th class="px-6 py-4">AI Credits</th>
                        <th class="px-6 py-4">Job Credits</th>
                        <th class="px-6 py-4">Actions</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${companies
            .map((company) => {
                const used = userCount(company.id);
                const limit = Number(company.userLimit || 1);
                const aiEnabled = isAiModuleEnabled(company);
                const aiRemaining = companyAiCreditsRemaining(company);
                const billing = calculateCheckpointBilling(company, used);
                return `
                            <tr class="hover:bg-slate-50 transition-colors">
                                <td class="px-6 py-4">
                                    <div class="font-bold text-slate-800">${escapeHtml(company.companyName)}</div>
                                    <div class="text-[10px] text-slate-500 font-medium">${escapeHtml(company.id)}</div>
                                </td>
                                <td class="px-6 py-4">
                                    <div class="font-bold text-xs text-slate-800">₹${billing.totalMonthly.toLocaleString("en-IN")}/mo</div>
                                    <div class="text-[10px] text-slate-500">Base ₹${billing.baseCharge.toLocaleString("en-IN")}${billing.extraTotal > 0 ? ` + ₹${billing.extraTotal.toLocaleString("en-IN")} extra` : ""}</div>
                                </td>
                                <td class="px-6 py-4">${badge(company.status || "active", statusTone(company.status))}</td>
                                <td class="px-6 py-4">
                                    <div class="flex flex-wrap gap-1">
                                        ${companyModuleBadges(company)}
                                    </div>
                                </td>
                                <td class="px-6 py-4">
                                    <div class="flex justify-between text-[10px] font-bold mb-1">
                                        <span>${used} / ${limit}</span>
                                        <span>${percent(used, limit)}%</span>
                                    </div>
                                    <div class="h-1.5 w-full bg-slate-100/50 rounded-full overflow-hidden">
                                        <div class="h-full bg-gradient-to-r from-blue-500 to-indigo-500" style="width: ${percent(used, limit)}%"></div>
                                    </div>
                                </td>
                                <td class="px-6 py-4">
                                    ${aiEnabled
                        ? `
                                    <div class="flex items-center gap-2">
                                        <span class="text-sm font-black text-slate-700">${aiRemaining.toLocaleString("en-IN")}</span>
                                        <div class="flex gap-1">
                                            <button class="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 flex items-center justify-center transition-colors" data-adjust-credits="${company.id}" title="Adjust AI Credits"><i class="fas fa-coins text-[10px]"></i></button>
                                            <button class="w-7 h-7 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors" data-view-credit-logs="${company.id}" title="View Credit History"><i class="fas fa-clock-rotate-left text-[10px]"></i></button>
                                        </div>
                                    </div>
                                    `
                        : `<span class="text-xs font-bold text-slate-400">AI module off</span>`}
                                </td>
                                <td class="px-6 py-4 text-xs font-black text-slate-700">
                                    ${Number(company.jobPostingCredits || 0).toLocaleString("en-IN")}
                                </td>
                                <td class="px-6 py-4">${recordActions("companies", company.id)}</td>
                            </tr>
                        `;
            })
            .join("")}
                </tbody>
            </table>
        </div>
    `;
}

function userTable(users) {
    if (!state.users.length) return empty("No users created yet.");
    if (!users.length) return empty("No users match the active filters.");
    return `
        <div class="table-wrap">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <th class="px-6 py-4">User</th>
                        <th class="px-6 py-4">Company</th>
                        <th class="px-6 py-4">Role</th>
                        <th class="px-6 py-4">Status</th>
                        <th class="px-6 py-4">Actions</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${users
            .map(
                (user) => `
                        <tr class="hover:bg-slate-50 transition-colors">
                            <td class="px-6 py-4">
                                <div class="flex items-center gap-3">
                                    <div class="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500/10 to-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-slate-700 text-xs font-black uppercase shadow-inner">
                                        ${escapeHtml(initials(user.name))}
                                    </div>
                                    <div>
                                        <div class="font-bold text-slate-800">${escapeHtml(user.name)}</div>
                                        <div class="text-[10px] text-slate-500 font-medium">${escapeHtml(user.email)}</div>
                                    </div>
                                </div>
                            </td>
                            <td class="px-6 py-4 text-xs font-medium text-slate-500">${escapeHtml(companyName(user.companyId))}</td>
                            <td class="px-6 py-4">${badge(getAllRoles()[user.role]?.label || user.role, "info")}</td>
                            <td class="px-6 py-4">${badge(user.status || "active", statusTone(user.status))}</td>
                            <td class="px-6 py-4">${recordActions("users", user.id)}</td>
                        </tr>
                    `
            )
            .join("")}
                </tbody>
            </table>
        </div>
    `;
}

// billing table removed

function contactsTable(leads) {
    if (!leads.length) return empty("No website leads found.");
    return `
        <div class="table-wrap overflow-x-auto">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <th class="px-6 py-4">Name</th>
                        <th class="px-6 py-4">Email</th>
                        <th class="px-6 py-4">Company Size</th>
                        <th class="px-6 py-4">Message</th>
                        <th class="px-6 py-4">Date</th>
                        <th class="px-6 py-4">Status</th>
                        <th class="px-6 py-4">Action</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${leads
            .map((lead) => {
                const date = lead.timestamp?.seconds ? new Date(lead.timestamp.seconds * 1000) : new Date(lead.timestamp || 0);
                const status = lead.status || "new";
                return `
                            <tr class="hover:bg-slate-50 transition-colors">
                                <td class="px-6 py-4 font-bold text-slate-800">${escapeHtml(lead.name || "Anonymous")}</td>
                                <td class="px-6 py-4 text-xs font-semibold text-slate-600">${escapeHtml(lead.email || "")}</td>
                                <td class="px-6 py-4">${badge(lead.company_size || "Unknown", "soft")}</td>
                                <td class="px-6 py-4 text-xs text-slate-600 max-w-xs truncate" title="${escapeHtml(lead.message || "")}">${escapeHtml(lead.message || "No message")}</td>
                                <td class="px-6 py-4 text-xs font-medium text-slate-500">${formatDateTime(date)}</td>
                                <td class="px-6 py-4">${badge(status, statusTone(status))}</td>
                                <td class="px-6 py-4">
                                    <select data-contact-id="${lead.id}" class="contact-status-selector px-2 py-1 bg-white border border-slate-200 rounded-lg text-slate-700 text-xs focus:border-blue-500 outline-none transition-colors">
                                        <option value="new" ${status === "new" ? "selected" : ""}>New</option>
                                        <option value="contacted" ${status === "contacted" ? "selected" : ""}>Contacted</option>
                                        <option value="converted" ${status === "converted" ? "selected" : ""}>Converted</option>
                                        <option value="dismissed" ${status === "dismissed" ? "selected" : ""}>Dismissed</option>
                                    </select>
                                </td>
                            </tr>
                        `;
            })
            .join("")}
                </tbody>
            </table>
        </div>
    `;
}

function recordActions(collectionName, id) {
    const actions = [
        recordActionButton("view", collectionName, id, "fa-eye", "View"),
        recordActionButton("edit", collectionName, id, "fa-pen", "Edit"),
        recordActionButton("delete", collectionName, id, "fa-trash", "Delete", true)
    ];

    // billing export action removed

    return `<div class="flex gap-2">${actions.join("")}</div>`;
}

function recordActionButton(action, collectionName, id, icon, title, danger = false) {
    const style = danger
        ? "bg-red-500/10 text-red-500 hover:bg-red-500/20"
        : "bg-slate-100/50 hover:bg-blue-500/20 hover:text-blue-400";
    return `
        <button class="w-8 h-8 rounded-lg ${style} flex items-center justify-center transition-all"
            data-record-action="${action}"
            data-collection="${collectionName}"
            data-record-id="${escapeHtml(id)}"
            title="${title}">
            <i class="fas ${icon} text-xs"></i>
        </button>
    `;
}

function companyUsageList() {
    if (!state.companies.length) return empty("No usage data yet.");
    return `<div class="grid gap-5">${state.companies
        .map((company) => {
            const used = userCount(company.id);
            const limit = Number(company.userLimit || 1);
            const p = percent(used, limit);
            const colorClass =
                p > 90
                    ? "from-rose-500 to-pink-500"
                    : p > 70
                        ? "from-amber-400 to-orange-500"
                        : "from-emerald-500 to-teal-500";
            const statusColor = company.status === "active" ? "text-emerald-600 bg-emerald-50" : "text-slate-600 bg-slate-100";
            return `
            <div class="p-5 rounded-2xl bg-gradient-to-br from-white to-slate-50 border-2 border-slate-100 hover:shadow-lg hover:border-slate-300 transition-all">
                <div class="flex justify-between items-center mb-4">
                    <div class="flex-1">
                        <strong class="text-base font-black text-slate-900">${escapeHtml(company.companyName)}</strong>
                        <p class="text-xs text-slate-500 font-medium mt-1">${escapeHtml(company.id)}</p>
                    </div>
                    <span class="text-xs font-bold px-3 py-1.5 rounded-lg ${statusColor}\">${company.status === "active" ? "✓ Active" : "⊘ Blocked"}</span>
                </div>
                <div class="flex justify-between items-center mb-3">
                    <span class="text-sm font-bold text-slate-700\">${used}/${limit} Users</span>
                    <span class="text-xs font-bold text-slate-500\">${p}%</span>
                </div>
                <div class="h-3 w-full bg-slate-200 rounded-full overflow-hidden shadow-inner">
                    <div class="h-full bg-gradient-to-r ${colorClass} transition-all duration-500 rounded-full shadow-md\" style="width: ${p}%\"></div>
                </div>
            </div>
        `;
        })
        .join("")}</div>`;
}
function badge(text, tone = "soft") {
    const tones = {
        success: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
        warning: "bg-amber-500/10 text-amber-400 border-amber-500/20",
        danger: "bg-rose-500/10 text-rose-400 border-rose-500/20",
        info: "bg-blue-500/10 text-blue-400 border-blue-500/20",
        soft: "bg-slate-500/10 text-slate-500 border-slate-500/20"
    };

    const cls = tones[tone] || tones.soft;
    return `<span class="px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase tracking-wider ${cls}">${escapeHtml(text)}</span>`;
}

function empty(message) {
    return `<div class="flex flex-col items-center justify-center p-12 text-slate-400 text-sm font-bold border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50 m-6"><i class="fas fa-folder-open text-4xl mb-4 text-slate-300"></i>${escapeHtml(message)}</div>`;
}

function statusTone(status = "") {
    if (["active", "accepted", "payment_received", "owner_confirmed", "completed"].includes(status)) return "success";
    if (["trialing", "grace", "invited", "pending", "pending_payment", "not_started"].includes(status))
        return "warning";
    if (["suspended", "cancelled", "expired", "past_due", "disabled", "halted", "payment_failed"].includes(status))
        return "danger";
    return "soft";
}

function userCount(companyId) {
    return state.users.filter((user) => user.companyId === companyId && user.status !== "disabled").length;
}

function companyName(companyId) {
    return state.companies.find((company) => company.id === companyId)?.companyName || "Unknown company";
}

function selectedCompany() {
    return state.session?.company || state.companies[0] || null;
}

function selectedSubscription(company) {
    return (
        state.session?.subscription ||
        state.subscriptions.find((sub) => sub.id === company?.subscriptionId) ||
        state.subscriptions[0] ||
        null
    );
}

function planName(planId) {
    return PLAN_CATALOG[planId]?.name || "Custom";
}

function featureLabel(featureKey) {
    return FEATURES[featureKey]?.label || featureKey;
}

function primaryActionLabel() {
    if (state.view === "companies") return "Create Company";
    if (state.view === "users") return "Invite User";
    if (state.view === "roles") return "Assign Role";
    if (state.view === "billing") return "Create Record";
    if (state.view === "emails") return "Add Email";
    if (state.view === "tickets") return "Sync Tickets";
    return "New Record";
}

window.WorkCosmoAccess = {
    hasPermission,
    canAddUser,
    canAccessModule,
    getCompanyUsers
};

const MODULE_BADGE_TONES = {
    blue: "bg-blue-500/10 text-blue-600 border-blue-500/20",
    purple: "bg-purple-500/10 text-purple-600 border-purple-500/20",
    emerald: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    orange: "bg-orange-500/10 text-orange-600 border-orange-500/20"
};

function companyModuleBadges(company) {
    const modulesEnabled = normalizeModulesEnabled(company.modulesEnabled || {});
    return COMPANY_MODULES.map((mod) => {
        const enabled = modulesEnabled[mod.key];
        const tone = MODULE_BADGE_TONES[mod.tone] || MODULE_BADGE_TONES.blue;
        return `<span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-black uppercase tracking-wide ${enabled ? tone : "bg-slate-100 text-slate-400 border-slate-200"}">
            <i class="fas ${mod.icon}"></i>${mod.label}
        </span>`;
    }).join("");
}

function renderCompanyModuleToggles(modulesEnabled = {}) {
    const enabled = normalizeModulesEnabled(modulesEnabled);
    return `
        <div class="grid gap-3 mt-2">
            <div>
                <label class="text-sm font-bold text-slate-700">Enabled Modules</label>
                <p class="text-xs text-slate-500 mt-1">Toggle which Workcosmo products this workspace can launch from Space.</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${COMPANY_MODULES.map((mod) => `
                    <label class="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 bg-slate-50/70 hover:bg-white transition-colors cursor-pointer">
                        <input type="checkbox" class="module-toggle mt-1" data-module-key="${mod.key}" ${enabled[mod.key] ? "checked" : ""} />
                        <span>
                            <span class="flex items-center gap-2 text-sm font-bold text-slate-800">
                                <i class="fas ${mod.icon} text-slate-500"></i>${mod.label}
                            </span>
                            <span class="block text-xs text-slate-500 mt-1">${mod.description}</span>
                        </span>
                    </label>
                `).join("")}
            </div>
        </div>
    `;
}

function readCompanyModuleToggles() {
    const modulesEnabled = COMPANY_MODULES.reduce((acc, mod) => {
        const input = document.querySelector(`.module-toggle[data-module-key="${mod.key}"]`);
        acc[mod.key] = Boolean(input?.checked);
        return acc;
    }, {});
    return normalizeModulesEnabled(modulesEnabled);
}

function bindAiCreditsSection() {
    const aiToggle = document.querySelector('.module-toggle[data-module-key="ai"]');
    const section = document.getElementById("aiCreditsSection");
    const input = document.getElementById("aiCredits");
    if (!aiToggle || !section) return;

    const sync = () => {
        const enabled = aiToggle.checked;
        section.classList.toggle("hidden", !enabled);
        if (input) {
            input.disabled = !enabled;
            if (!enabled) input.value = "0";
        }
    };

    aiToggle.addEventListener("change", sync);
    sync();
}

function showCompanyModal() {
    openModal({
        title: "Create Company Workspace",
        submitLabel: "Provision Workspace",
        content: `
            <div class="grid gap-1.5">
                <label for="companyName" class="text-sm font-bold text-slate-700">Company Name</label>
                <input id="companyName" required placeholder="e.g. Udaan Talent Partners" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-1.5">
                <label for="companySubdomain" class="text-sm font-bold text-slate-700">Client ID / Subdomain</label>
                <input id="companySubdomain" required placeholder="e.g. udaan-talent" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-4 grid-cols-2 mt-2">
                <div class="grid gap-1.5">
                    <label for="userLimit" class="text-sm font-bold text-slate-700">User Limit</label>
                    <input id="userLimit" type="number" min="1" value="5" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                </div>
                <div class="grid gap-1.5">
                    <label for="jobPostingCredits" class="text-sm font-bold text-slate-700">Job Posting Credits</label>
                    <input id="jobPostingCredits" type="number" min="0" value="10" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                </div>
            </div>
            ${renderCompanyModuleToggles()}
            <div id="aiCreditsSection" class="grid gap-1.5 mt-2">
                <label for="aiCredits" class="text-sm font-bold text-slate-700">AI Module Credits</label>
                <input id="aiCredits" type="number" min="0" value="50000" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                <p class="text-xs text-slate-500">Initial credit balance for AI features when the AI module is enabled.</p>
            </div>
            <div class="grid gap-4 grid-cols-2 mt-2">
                <div class="grid gap-1.5">
                    <label for="baseCharge" class="text-sm font-bold text-slate-700">Base Monthly Charge (₹)</label>
                    <input id="baseCharge" type="number" min="0" value="${DEFAULT_BASE_CHARGE}" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                </div>
                <div class="grid gap-1.5">
                    <label for="billingCycle" class="text-sm font-bold text-slate-700">Billing Cycle</label>
                    <select id="billingCycle" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                        <option value="monthly">Monthly</option>
                        <option value="quarterly">Quarterly</option>
                        <option value="annual">Annual</option>
                    </select>
                </div>
            </div>
            ${renderCheckpointEditor(DEFAULT_CHECKPOINTS)}
            <div class="grid gap-1.5 mt-2">
                <label for="ownerName" class="text-sm font-bold text-slate-700">Owner Name</label>
                <input id="ownerName" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-1.5">
                <label for="ownerEmail" class="text-sm font-bold text-slate-700">Owner Email</label>
                <input id="ownerEmail" type="email" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
        `,
        onSubmit: async (e, form, close) => {
            const companySubdomain = getClientId(document.getElementById("companySubdomain").value);
            if (!companySubdomain) {
                toast("Enter a valid client ID / subdomain.", true);
                return;
            }

            const ownerEmail = document.getElementById("ownerEmail").value.trim().toLowerCase();
            const ownerName = document.getElementById("ownerName").value.trim();
            const companyNameVal = document.getElementById("companyName").value.trim();
            const baseCharge = Number(document.getElementById("baseCharge").value || DEFAULT_BASE_CHARGE);
            const customCheckpoints = readCheckpointEditor();

            let provisioned;
            try {
                toast("Provisioning Auth & sending onboarding email...", false);
                provisioned = await provisionAccountAutomated({
                    email: ownerEmail,
                    name: ownerName,
                    companyId: companySubdomain,
                    companyName: companyNameVal
                });
            } catch (err) {
                toast("Account provisioning failed: " + err.message, true);
                return;
            }

            await createCompanyWorkspace({
                companyId: companySubdomain,
                companyName: companyNameVal,
                userLimit: Number(document.getElementById("userLimit").value || 5),
                modulesEnabled: readCompanyModuleToggles(),
                aiCredits: Number(document.getElementById("aiCredits").value || 0),
                jobPostingCredits: Number(document.getElementById("jobPostingCredits").value || 0),
                baseCharge,
                customCheckpoints,
                pricing: `₹${baseCharge.toLocaleString("en-IN")}/mo`,
                billingCycle: document.getElementById("billingCycle").value,
                ownerId: provisioned.uid,
                ownerName,
                ownerEmail
            });

            await loadData();
            renderShell();

            const emailNote = provisioned.emailResult?.sent
                ? "Onboarding email sent automatically via Resend."
                : `Email not sent (${provisioned.emailResult?.reason || "manual"}).`;
            const pwdLine = provisioned.tempPassword ? `\nTemporary Password: ${provisioned.tempPassword}` : "";
            const credentialsText = `Space URL: https://space.workcosmo.in\nClient ID: ${companySubdomain}\nEmail: ${ownerEmail}${pwdLine}`;
            navigator.clipboard?.writeText(credentialsText);
            alert(`Workspace Provisioned!\n${emailNote}\n\nCredentials copied to clipboard:\n${credentialsText}`);
            close();
        }
    });

    // Auto-fill subdomain logic inside modal
    setTimeout(() => {
        const cName = document.getElementById("companyName");
        const cSub = document.getElementById("companySubdomain");
        if (cName && cSub) {
            cName.addEventListener("input", () => {
                if (!cSub.value || cSub.value === getClientId(cName.value.slice(0, -1))) {
                    cSub.value = getClientId(cName.value);
                }
            });
        }
        bindAiCreditsSection();
    }, 100);
}

function showEditCompanyModal(company) {
    const modulesEnabled = normalizeModulesEnabled(company.modulesEnabled || {});
    const aiEnabled = modulesEnabled.ai;
    const aiRemaining = companyAiCreditsRemaining(company);

    openModal({
        title: `Edit Company — ${company.companyName}`,
        submitLabel: "Save Changes",
        content: `
            <div class="grid gap-1.5">
                <label for="editCompanyName" class="text-sm font-bold text-slate-700">Company Name</label>
                <input id="editCompanyName" required value="${escapeHtml(company.companyName || "")}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-1.5 mt-2">
                <label class="text-sm font-bold text-slate-700">Client ID</label>
                <input value="${escapeHtml(company.id)}" disabled class="w-full min-h-[42px] px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-slate-500">
            </div>
            <div class="grid gap-4 grid-cols-2 mt-2">
                <div class="grid gap-1.5">
                    <label for="editUserLimit" class="text-sm font-bold text-slate-700">User Limit</label>
                    <input id="editUserLimit" type="number" min="1" value="${Number(company.userLimit || 1)}" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                </div>
                <div class="grid gap-1.5">
                    <label for="editJobPostingCredits" class="text-sm font-bold text-slate-700">Job Posting Credits</label>
                    <input id="editJobPostingCredits" type="number" min="0" value="${Number(company.jobPostingCredits || 0)}" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                </div>
            </div>
            <div class="grid gap-4 grid-cols-2 mt-2">
                <div class="grid gap-1.5">
                    <label for="editBaseCharge" class="text-sm font-bold text-slate-700">Base Monthly Charge (₹)</label>
                    <input id="editBaseCharge" type="number" min="0" value="${Number(company.baseCharge ?? DEFAULT_BASE_CHARGE)}" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                </div>
                <div class="grid gap-1.5">
                    <label for="editBillingCycle" class="text-sm font-bold text-slate-700">Billing Cycle</label>
                    <select id="editBillingCycle" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                        <option value="monthly" ${company.billingCycle === "monthly" ? "selected" : ""}>Monthly</option>
                        <option value="quarterly" ${company.billingCycle === "quarterly" ? "selected" : ""}>Quarterly</option>
                        <option value="annual" ${company.billingCycle === "annual" ? "selected" : ""}>Annual</option>
                    </select>
                </div>
            </div>
            ${renderCheckpointEditor(calculateCheckpointBilling(company, userCount(company.id)).breakdown)}
            <div class="grid gap-1.5 mt-2">
                <label for="editStatus" class="text-sm font-bold text-slate-700">Status</label>
                <select id="editStatus" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                    <option value="active" ${company.status === "active" ? "selected" : ""}>Active</option>
                    <option value="blocked" ${company.status === "blocked" ? "selected" : ""}>Blocked</option>
                    <option value="inactive" ${company.status === "inactive" ? "selected" : ""}>Inactive</option>
                </select>
            </div>
            ${renderCompanyModuleToggles(modulesEnabled)}
            <div id="aiCreditsSection" class="grid gap-3 mt-2">
                <div class="p-4 rounded-2xl bg-gradient-to-br from-orange-50 to-amber-50 border border-orange-100">
                    <div class="text-[10px] font-black uppercase tracking-widest text-orange-500 mb-1">AI Module Utilization</div>
                    <div class="text-2xl font-black text-orange-700">${aiRemaining.toLocaleString("en-IN")}</div>
                    <div class="text-xs text-orange-500 font-medium mt-1">Credits remaining for AI usage</div>
                </div>
                <div class="grid gap-1.5">
                    <label for="editAiCredits" class="text-sm font-bold text-slate-700">AI Module Credit Allocation</label>
                    <input id="editAiCredits" type="number" min="0" value="${Number(company.aiCredits || 0)}" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                    <p class="text-xs text-slate-500">Allocated AI credits for this workspace. Use the coins button in the table to adjust remaining balance.</p>
                </div>
                <label class="flex items-center gap-2 text-sm text-slate-700">
                    <input id="resetAiCreditsRemaining" type="checkbox" />
                    Reset remaining credits to match allocation on save
                </label>
            </div>
        `,
        onSubmit: async (_e, _form, close) => {
            const nextModules = readCompanyModuleToggles();
            const baseCharge = Number(document.getElementById("editBaseCharge").value || DEFAULT_BASE_CHARGE);
            const customCheckpoints = readCheckpointEditor();
            await updateCompanyWorkspace(company.id, {
                companyName: document.getElementById("editCompanyName").value.trim(),
                userLimit: Number(document.getElementById("editUserLimit").value || 1),
                jobPostingCredits: Number(document.getElementById("editJobPostingCredits").value || 0),
                baseCharge,
                customCheckpoints,
                pricing: `₹${baseCharge.toLocaleString("en-IN")}/mo`,
                billingCycle: document.getElementById("editBillingCycle").value,
                status: document.getElementById("editStatus").value,
                modulesEnabled: nextModules,
                aiCredits: Number(document.getElementById("editAiCredits").value || 0),
                resetAiCreditsRemaining: document.getElementById("resetAiCreditsRemaining")?.checked
            });

            await loadData();
            renderShell();
            toast("Company workspace updated.");
            close();
        }
    });

    setTimeout(() => {
        bindAiCreditsSection();
        const section = document.getElementById("aiCreditsSection");
        if (section && !aiEnabled) {
            section.classList.add("hidden");
        }
    }, 100);
}

function showUserModal() {
    openModal({
        title: "Invite User",
        submitLabel: "Create Login Profile",
        content: `
            <div class="grid gap-1.5">
                <label for="userCompany" class="text-sm font-bold text-slate-700">Company</label>
                <select id="userCompany" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                    <option value="">Select company</option>
                    ${state.companies.map((company) => `<option value="${company.id}">${escapeHtml(company.companyName)} - ${userCount(company.id)}/${company.userLimit || 1}</option>`).join("")}
                </select>
            </div>
            <div class="grid gap-1.5">
                <label for="inviteName" class="text-sm font-bold text-slate-700">User Name</label>
                <input id="inviteName" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-1.5">
                <label for="inviteEmail" class="text-sm font-bold text-slate-700">Email</label>
                <input id="inviteEmail" type="email" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
            </div>
            <div class="grid gap-1.5">
                <label for="inviteRole" class="text-sm font-bold text-slate-700">Role</label>
                <select id="inviteRole" required class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                    ${Object.values(getAllRoles())
                .map((role) => `<option value="${role.id}">${role.label}</option>`)
                .join("")}
                </select>
            </div>
        `,
        onSubmit: async (e, form, close) => {
            const company = state.companies.find((item) => item.id === document.getElementById("userCompany").value);
            const activeUserCount = userCount(company.id);
            const check = canAddUser(company, activeUserCount);
            if (!check.allowed) {
                toast(check.reason, true);
                return;
            }

            const inviteEmail = document.getElementById("inviteEmail").value.trim().toLowerCase();
            const inviteName = document.getElementById("inviteName").value.trim();
            const inviteRole = document.getElementById("inviteRole").value;

            let provisioned;
            try {
                toast("Provisioning user & sending Space invite...", false);
                provisioned = await provisionAccountAutomated({
                    email: inviteEmail,
                    name: inviteName,
                    companyId: company.id,
                    companyName: company.companyName
                });
            } catch (err) {
                toast("Account provisioning failed: " + err.message, true);
                return;
            }

            await inviteUser({
                company,
                activeUserCount,
                userId: provisioned.uid,
                name: inviteName,
                email: inviteEmail,
                role: inviteRole
            });
            await loadData();
            renderShell();

            const emailNote = provisioned.emailResult?.sent
                ? "Onboarding email sent automatically via Resend."
                : `Email not sent (${provisioned.emailResult?.reason || "manual"}).`;
            const pwdLine = provisioned.tempPassword ? `\nTemporary Password: ${provisioned.tempPassword}` : "";
            const credentialsText = `Space URL: https://space.workcosmo.in\nClient ID: ${company.id}\nEmail: ${inviteEmail}${pwdLine}`;
            navigator.clipboard?.writeText(credentialsText);
            alert(`Login Profile Created!\n${emailNote}\n\nCredentials copied to clipboard:\n${credentialsText}`);
            close();
        }
    });
}

// Billing modal, record view, and invoice export removed

function showRoleModal() {
    openModal({
        title: "Assign Member Role",
        submitLabel: "Update Permissions",
        content: `
            <div class="grid gap-1.5">
                <label class="text-sm font-bold text-slate-700">Select User</label>
                <select id="roleUser" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" required>
                    <option value="">Select a member...</option>
                    ${state.users.map((user) => `<option value="${user.id}">${escapeHtml(user.name)} (${escapeHtml(user.email)})</option>`).join("")}
                </select>
            </div>
            <div class="grid gap-1.5 mt-2">
                <label class="text-sm font-bold text-slate-700">Target Role</label>
                <div class="grid grid-cols-2 gap-3">
                    ${Object.values(getAllRoles())
                .map(
                    (role) => `
                        <label class="relative flex flex-col p-4 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer hover:border-pink-300 hover:bg-white hover:shadow-md transition-all has-[:checked]:border-pink-500 has-[:checked]:bg-white has-[:checked]:ring-4 has-[:checked]:ring-pink-500/10">
                            <input type="radio" name="roleValue" value="${role.id}" class="sr-only" required>
                            <span class="text-sm font-bold text-slate-800">${role.label}</span>
                            <span class="text-[10px] text-slate-500 font-medium mt-1">${role.permissions.length} Permissions</span>
                        </label>
                    `
                )
                .join("")}
                </div>
            </div>
        `,
        onSubmit: async (e, form, close) => {
            const userId = document.getElementById("roleUser").value;
            const role = document.querySelector('input[name="roleValue"]:checked').value;
            await assignRole(userId, role);
            await loadData();
            renderShell();
            toast("Role assigned successfully.");
            close();
        }
    });
}

async function handleCustomRoleSubmit(event) {
    event.preventDefault();
    const label = document.getElementById("customRoleLabel").value.trim();
    const permsInputs = document.querySelectorAll('input[name="customRolePerms"]:checked');
    const permissions = Array.from(permsInputs).map((input) => input.value);

    if (!label) {
        toast("Role label is required.", true);
        return;
    }

    try {
        if (state.editingRoleId) {
            await updateCustomRole(state.editingRoleId, {
                label,
                permissions
            });
            state.editingRoleId = null;
            toast("Role updated successfully.");
        } else {
            const roleId = "custom_" + label.toLowerCase().replace(/[^a-z0-9]/g, "_");
            if (getAllRoles()[roleId]) {
                toast(`Role ID "${roleId}" is already in use. Please choose a different label.`, true);
                return;
            }
            await createCustomRole("global", {
                label,
                permissions
            });
            toast("Role created successfully.");
        }
        await loadData();
        renderShell();
    } catch (error) {
        console.error(error);
        toast(error.message, true);
    }
}

function handleEditRoleClick(docId) {
    const role = Object.values(DYNAMIC_ROLES).find((r) => r.docId === docId);
    if (role) {
        state.editingRoleId = docId;
        renderShell();

        // Populate form fields after rendering
        document.getElementById("customRoleLabel").value = role.label;
        const perms = role.permissions;
        document.querySelectorAll('input[name="customRolePerms"]').forEach((checkbox) => {
            checkbox.checked = perms.includes(checkbox.value);
        });
    }
}

async function handleDeleteRoleClick(docId) {
    if (
        confirm(
            "Are you sure you want to delete this custom role? Users assigned to this role may lose access permissions."
        )
    ) {
        try {
            await deleteRecord("roles", docId);
            toast("Role deleted successfully.");
            if (state.editingRoleId === docId) {
                state.editingRoleId = null;
            }
            await loadData();
            renderShell();
        } catch (error) {
            console.error(error);
            toast(error.message, true);
        }
    }
}

function showAiCreditsModal(companyId) {
    const company = state.companies.find((c) => c.id === companyId);
    if (!company) {
        toast("Company not found.", true);
        return;
    }
    if (!isAiModuleEnabled(company)) {
        toast("Enable the AI module for this company before managing AI credits.", true);
        return;
    }
    const currentCredits = companyAiCreditsRemaining(company);

    openModal({
        title: `Adjust AI Credits — ${company.companyName}`,
        submitLabel: "Apply Credit Change",
        content: `
            <div class="p-4 rounded-2xl bg-gradient-to-br from-indigo-50 to-violet-50 border border-indigo-100 mb-4">
                <div class="text-[10px] font-black uppercase tracking-widest text-indigo-500 mb-1">Current Balance</div>
                <div class="text-3xl font-black text-indigo-700">${currentCredits.toLocaleString("en-IN")}</div>
                <div class="text-xs text-indigo-400 font-medium mt-1">AI credits remaining</div>
            </div>
            <div class="grid gap-1.5">
                <label for="creditAction" class="text-sm font-bold text-slate-700">Action</label>
                <select id="creditAction" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all">
                    <option value="add">Add Credits (Top-up)</option>
                    <option value="set">Set to Exact Value</option>
                    <option value="deduct">Deduct Credits</option>
                </select>
            </div>
            <div class="grid gap-1.5 mt-4">
                <label for="creditAmount" class="text-sm font-bold text-slate-700">Amount</label>
                <input id="creditAmount" type="number" min="0" required value="10000" placeholder="Number of credits" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
            </div>
            <div class="grid gap-1.5 mt-4">
                <label for="creditReason" class="text-sm font-bold text-slate-700">Reason (optional)</label>
                <input id="creditReason" type="text" placeholder="e.g. Monthly top-up, bonus credits" class="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all" />
            </div>
        `,
        onSubmit: async (_e, _form, close) => {
            const action = document.getElementById("creditAction").value;
            const amount = Number(document.getElementById("creditAmount").value || 0);
            const reason = document.getElementById("creditReason").value.trim();

            if (amount < 0 || isNaN(amount)) {
                toast("Enter a valid positive number.", true);
                return;
            }

            let newBalance;
            if (action === "add") {
                newBalance = currentCredits + amount;
            } else if (action === "set") {
                newBalance = amount;
            } else if (action === "deduct") {
                newBalance = Math.max(0, currentCredits - amount);
            }

            await updateRecord("companies", companyId, {
                aiCreditsRemaining: newBalance,
                aiCredits: Math.max(Number(company.aiCredits || 0), newBalance)
            });

            // Also log the adjustment in an activity record
            try {
                await createRecord("activityLogs", {
                    companyId,
                    type: "ai_credit_adjustment",
                    action,
                    amount,
                    previousBalance: currentCredits,
                    newBalance,
                    reason: reason || `AI credit ${action}`,
                    performedBy: state.session.user?.email || "platform_admin",
                    createdAt: new Date().toISOString()
                });
            } catch (logError) {
                console.warn("Activity log write skipped:", logError);
            }

            // Sync subscription too if it exists
            if (company.subscriptionId) {
                try {
                    await updateRecord("subscriptions", company.subscriptionId, {
                        aiCreditsRemaining: newBalance
                    });
                } catch (subError) {
                    console.warn("Subscription credit sync skipped:", subError);
                }
            }

            await loadData();
            renderShell();
            toast(
                `AI credits updated: ${currentCredits.toLocaleString("en-IN")} → ${newBalance.toLocaleString("en-IN")}`
            );
            close();
        }
    });
}

async function showAiCreditsHistoryModal(companyId) {
    const company = state.companies.find((c) => c.id === companyId);
    if (!company) {
        toast("Company not found.", true);
        return;
    }

    openModal({
        title: `Credit History — ${company.companyName}`,
        cancelLabel: "Close",
        isForm: false,
        onSubmit: null,
        content: `
            <div id="credit-logs-timeline-container" class="py-2">
                <div class="flex flex-col items-center justify-center py-12 text-center">
                    <div class="w-10 h-10 rounded-full bg-slate-50 text-indigo-500 flex items-center justify-center animate-spin mb-4">
                        <i class="fas fa-circle-notch text-xl animate-spin"></i>
                    </div>
                    <span class="text-xs text-slate-500 font-medium font-sans">Fetching historical ledger...</span>
                </div>
            </div>
        `
    });

    const container = document.getElementById("credit-logs-timeline-container");
    if (container) {
        try {
            const logs = await listByCompany("activityLogs", companyId, "createdAt");
            const creditLogs = logs.filter((log) => log.type === "ai_credit_adjustment");
            if (creditLogs.length === 0) {
                container.innerHTML = `
                    <div class="flex flex-col items-center justify-center py-8 text-center animate-fade-in">
                        <div class="w-16 h-16 bg-slate-50 text-slate-400 rounded-full flex items-center justify-center text-xl mb-4">
                            <i class="fas fa-history"></i>
                        </div>
                        <h4 class="text-sm font-bold text-slate-800">No Adjustment History</h4>
                        <p class="text-xs text-slate-500 max-w-xs mt-1">This company workspace hasn't had any manual AI credit adjustments yet.</p>
                    </div>
                `;
                return;
            }

            container.innerHTML = `
                <div class="relative border-l-2 border-slate-100 pl-6 ml-3 space-y-6 animate-fade-in">
                    ${creditLogs
                    .map((log) => {
                        let badgeColor = "bg-indigo-50 text-indigo-700 border-indigo-100";
                        let actionLabel = "Set to";
                        let icon = "fa-equals";
                        if (log.action === "add") {
                            badgeColor = "bg-emerald-50 text-emerald-700 border-emerald-100";
                            actionLabel = "Added";
                            icon = "fa-plus";
                        } else if (log.action === "deduct") {
                            badgeColor = "bg-rose-50 text-rose-700 border-rose-100";
                            actionLabel = "Deducted";
                            icon = "fa-minus";
                        }

                        return `
                            <div class="relative group">
                                <div class="absolute -left-[35px] top-1 w-6 h-6 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center text-[9px] text-slate-500 transition-colors group-hover:border-indigo-400 group-hover:text-indigo-600">
                                    <i class="fas ${icon}"></i>
                                </div>
                                
                                <div>
                                    <div class="flex items-center justify-between gap-4">
                                        <div class="flex items-center gap-2">
                                            <span class="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded border ${badgeColor}">
                                                ${actionLabel} ${Number(log.amount || 0).toLocaleString("en-IN")}
                                            </span>
                                        </div>
                                        <span class="text-[10px] text-slate-400 font-medium">${formatDateTime(log.createdAt)}</span>
                                    </div>
                                    <div class="mt-1.5 text-xs font-bold text-slate-800 leading-relaxed">
                                        ${escapeHtml(log.reason || "AI credit modification")}
                                    </div>
                                    <div class="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500 font-medium">
                                        <i class="fas fa-user-shield text-[8px]"></i>
                                        <span>Admin: ${escapeHtml(log.performedBy || "unknown")}</span>
                                        <span class="text-slate-300">•</span>
                                        <span>Balance: ${Number(log.previousBalance || 0).toLocaleString("en-IN")} → ${Number(log.newBalance || 0).toLocaleString("en-IN")}</span>
                                    </div>
                                </div>
                            </div>
                        `;
                    })
                    .join("")}
                </div>
            `;
        } catch (error) {
            container.innerHTML = `
                <div class="p-4 rounded-xl bg-red-50 text-red-700 text-xs border border-red-100 flex items-center gap-2">
                    <i class="fas fa-triangle-exclamation"></i>
                    <span>Failed to load adjustment history: ${escapeHtml(error.message)}</span>
                </div>
            `;
        }
    }
}

async function provisionAccountAutomated({ email, name, companyId, companyName }) {
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : "";
    let fallbackReason = "Server provisioning API unavailable";
    try {
        const res = await fetch("/api/admin/provision-account", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ email, name, companyId, companyName, sendEmail: true })
        });
        if (res.ok) {
            return await res.json();
        }
        const rawText = await res.text().catch(() => "");
        let errData = {};
        try { errData = JSON.parse(rawText); } catch (_) {}
        if (res.status >= 400 && res.status < 500 && res.status !== 404) {
            throw new Error(errData.error || "Provisioning API rejected request.");
        }
        fallbackReason = errData.error || (rawText ? rawText.slice(0, 120) : `API returned ${res.status}`);
    } catch (err) {
        if (!String(err.message || "").includes("Failed to fetch") && !String(err.message || "").includes("NetworkError")) {
            throw err;
        }
        fallbackReason = "Local dev server (/api not active)";
    }

    // Fallback to client-side secondaryAuth when /api/admin/provision-account is not configured or local
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#";
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    const tempPassword = Array.from(arr, (v) => chars[v % chars.length]).join("");

    try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, email, tempPassword);
        return {
            uid: cred.user.uid,
            email,
            isNewAuth: true,
            tempPassword,
            emailResult: { sent: false, reason: fallbackReason }
        };
    } catch (authError) {
        if (authError.code === "auth/email-already-in-use") {
            const uid = prompt(
                "An authentication account with this email already exists.\nEnter their existing Firebase UID to link it (or click Cancel):"
            );
            if (!uid) throw new Error("Provisioning cancelled.");
            return {
                uid: uid.trim(),
                email,
                isNewAuth: false,
                tempPassword: null,
                emailResult: { sent: false, reason: fallbackReason }
            };
        }
        throw authError;
    }
}

function renderCheckpointEditor(checkpoints = []) {
    const rows = (Array.isArray(checkpoints) ? checkpoints : DEFAULT_CHECKPOINTS).map((cp, idx) => `
        <div class="checkpoint-row grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200" data-key="${escapeHtml(cp.key || `custom_${idx}`)}">
            <input class="cp-label col-span-5 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800" value="${escapeHtml(cp.label || "")}" placeholder="Checkpoint label" />
            <input class="cp-included col-span-3 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800" type="number" min="0" value="${Number(cp.includedUnits || 0)}" title="Included units" placeholder="Incl." />
            <input class="cp-price col-span-3 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800" type="number" min="0" value="${Number(cp.unitPrice || 0)}" title="Extra ₹/unit" placeholder="₹/unit" />
            <button type="button" onclick="this.closest('.checkpoint-row').remove()" class="col-span-1 text-slate-400 hover:text-red-500 text-xs" title="Remove"><i class="fas fa-times"></i></button>
            ${cp.used !== undefined ? `<div class="col-span-12 text-[10px] text-slate-500">Current usage: <strong>${cp.used}</strong> • Overage: <strong>${cp.overage}</strong> (₹${Number(cp.charge || 0).toLocaleString("en-IN")})</div>` : ""}
        </div>
    `).join("");

    return `
        <div class="grid gap-2 mt-3 pt-3 border-t border-slate-200">
            <div class="flex items-center justify-between">
                <label class="text-sm font-bold text-slate-700">Custom Usage Checkpoints (Extra Charges)</label>
                <button type="button" onclick="window.addCheckpointRow()" class="text-xs font-bold text-pink-600 hover:underline">+ Add Checkpoint</button>
            </div>
            <div class="grid grid-cols-12 gap-2 px-2.5 text-[10px] font-bold uppercase text-slate-400">
                <span class="col-span-5">Feature / Checkpoint</span>
                <span class="col-span-3">Included</span>
                <span class="col-span-3">Extra ₹/Unit</span>
            </div>
            <div id="checkpointEditorList" class="grid gap-2">${rows}</div>
        </div>
    `;
}

window.addCheckpointRow = () => {
    const list = document.getElementById("checkpointEditorList");
    if (!list) return;
    const row = document.createElement("div");
    row.className = "checkpoint-row grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200";
    row.setAttribute("data-key", `custom_${Date.now()}`);
    row.innerHTML = `
        <input class="cp-label col-span-5 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800" placeholder="e.g. Custom Integration" />
        <input class="cp-included col-span-3 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800" type="number" min="0" value="0" placeholder="Incl." />
        <input class="cp-price col-span-3 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800" type="number" min="0" value="500" placeholder="₹/unit" />
        <button type="button" onclick="this.closest('.checkpoint-row').remove()" class="col-span-1 text-slate-400 hover:text-red-500 text-xs" title="Remove"><i class="fas fa-times"></i></button>
    `;
    list.appendChild(row);
};

function readCheckpointEditor() {
    const rows = Array.from(document.querySelectorAll("#checkpointEditorList .checkpoint-row"));
    return rows.map((row) => {
        const label = row.querySelector(".cp-label")?.value.trim() || "Custom Checkpoint";
        const key = row.getAttribute("data-key") || label.toLowerCase().replace(/[^a-z0-9_]+/g, "_");
        return {
            key,
            label,
            includedUnits: Number(row.querySelector(".cp-included")?.value || 0),
            unitPrice: Number(row.querySelector(".cp-price")?.value || 0),
            active: true
        };
    });
}
