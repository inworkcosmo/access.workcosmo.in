import { getRole } from "../config/rbac.js";
import { modulesToFeatures, normalizeModulesEnabled } from "../config/modules.js";
import { atomicCreateCompany, listByCompany, setRecord, updateRecord } from "./firestoreService.js";
import { canAddUser } from "./accessControlService.js";

export const DEFAULT_BASE_CHARGE = 30000;

export const DEFAULT_CHECKPOINTS = [
    { key: "extra_users", label: "Extra Users / Seats", includedUnits: 5, unitPrice: 1500, active: true },
    { key: "daily_meetings", label: "Daily.co Video Meetings", includedUnits: 100, unitPrice: 50, active: true },
    { key: "ai_calls", label: "Workcosmo AI Calls", includedUnits: 500, unitPrice: 10, active: true }
];

export function normalizeCheckpoints(list) {
    if (!Array.isArray(list) || !list.length) {
        return DEFAULT_CHECKPOINTS.map((c) => ({ ...c }));
    }
    return list.map((c) => ({
        key: String(c.key || c.label || "custom").toLowerCase().replace(/[^a-z0-9_]+/g, "_"),
        label: String(c.label || "Custom Checkpoint").trim(),
        includedUnits: Number(c.includedUnits || 0),
        unitPrice: Number(c.unitPrice || 0),
        manualUsedUnits: Number(c.manualUsedUnits || 0),
        active: c.active !== false
    }));
}

export function calculateCheckpointBilling(company = {}, activeUserCount = 0) {
    const baseCharge = Number(company.baseCharge ?? DEFAULT_BASE_CHARGE);
    const checkpoints = normalizeCheckpoints(company.customCheckpoints);
    const usage = company.usageCounters || {};

    let extraTotal = 0;
    const breakdown = checkpoints.map((cp) => {
        let used = Number(cp.manualUsedUnits || 0);
        if (cp.key === "extra_users") used = Math.max(used, Number(activeUserCount || 0));
        else if (cp.key === "daily_meetings") used = Math.max(used, Number(usage.dailyMeetings || 0));
        else if (cp.key === "ai_calls") used = Math.max(used, Number(usage.aiCalls || 0));

        const overage = cp.active ? Math.max(0, used - Number(cp.includedUnits || 0)) : 0;
        const charge = overage * Number(cp.unitPrice || 0);
        extraTotal += charge;
        return { ...cp, used, overage, charge };
    });

    return {
        baseCharge,
        extraTotal,
        totalMonthly: baseCharge + extraTotal,
        breakdown
    };
}

export async function createCompanyWorkspace(input) {
    const companyId = input.companyId || crypto.randomUUID();
    const ownerId = input.ownerId || crypto.randomUUID();
    const modulesEnabled = normalizeModulesEnabled(input.modulesEnabled);
    const aiCredits = modulesEnabled.ai ? Number(input.aiCredits || 0) : 0;
    const baseCharge = Number(input.baseCharge ?? DEFAULT_BASE_CHARGE);
    const customCheckpoints = normalizeCheckpoints(input.customCheckpoints);

    return atomicCreateCompany({
        company: {
            companyId,
            clientId: companyId,
            subdomain: companyId,
            companyName: input.companyName,
            ownerId,
            userLimit: Number(input.userLimit || 5),
            aiCredits,
            aiCreditsRemaining: aiCredits,
            jobPostingCredits: Number(input.jobPostingCredits || 0),
            baseCharge,
            customCheckpoints,
            usageCounters: { dailyMeetings: 0, aiCalls: 0 },
            pricing: input.pricing || `₹${baseCharge.toLocaleString("en-IN")}/mo`,
            billingCycle: input.billingCycle || "monthly",
            status: "active",
            modulesEnabled,
            features: modulesToFeatures(modulesEnabled)
        },
        owner: {
            userId: ownerId,
            name: input.ownerName,
            email: input.ownerEmail.toLowerCase(),
            role: "admin",
            status: "active",
            inviteStatus: "accepted",
            companyId
        }
    });
}

export async function updateCompanyWorkspace(companyId, input) {
    const modulesEnabled = normalizeModulesEnabled(input.modulesEnabled);
    const aiEnabled = modulesEnabled.ai;
    const baseCharge = Number(input.baseCharge ?? DEFAULT_BASE_CHARGE);

    const payload = {
        companyName: input.companyName,
        userLimit: Number(input.userLimit || 1),
        jobPostingCredits: Number(input.jobPostingCredits || 0),
        baseCharge,
        customCheckpoints: normalizeCheckpoints(input.customCheckpoints),
        pricing: input.pricing || `₹${baseCharge.toLocaleString("en-IN")}/mo`,
        billingCycle: input.billingCycle || "monthly",
        status: input.status || "active",
        modulesEnabled,
        features: modulesToFeatures(modulesEnabled)
    };

    if (aiEnabled && input.aiCredits !== undefined) {
        payload.aiCredits = Number(input.aiCredits || 0);
        if (input.resetAiCreditsRemaining) {
            payload.aiCreditsRemaining = payload.aiCredits;
        }
    }

    await updateRecord("companies", companyId, payload);
    return companyId;
}

export async function inviteUser({ company, activeUserCount, userId, name, email, role }) {
    const check = canAddUser(company, activeUserCount);
    if (!check.allowed) throw new Error(check.reason);

    return setRecord("users", userId, {
        userId,
        companyId: company.id,
        name,
        email: email.toLowerCase(),
        role,
        status: "active",
        inviteStatus: "credentials_sent",
        credentialsProvidedBy: "platform_admin",
        activatedAt: new Date().toISOString()
    });
}

export async function assignRole(userId, role) {
    if (!getRole(role)) throw new Error("Unknown role.");
    await updateRecord("users", userId, { role });
}

export async function getCompanyUsers(companyId) {
    return listByCompany("users", companyId);
}

export async function getCompanyActivity(companyId) {
    return listByCompany("activityLogs", companyId, "createdAt");
}
