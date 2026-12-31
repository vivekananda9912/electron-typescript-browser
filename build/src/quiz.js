"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createQuizClient = createQuizClient;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const dotenv_1 = require("dotenv");
const project = "https://kvwjpzowmqhwlehrbxwx.supabase.co";
function readConfig(file) {
    return (0, node_fs_1.existsSync)(file) ? (0, dotenv_1.parse)((0, node_fs_1.readFileSync)(file)) : {};
}
function credentials() {
    const local = readConfig((0, node_path_1.join)(process.env.APPDATA || process.env.HOME || ".", "EducationalBrowser", "config.env"));
    const file = process.env.SUPABASE_CONFIG_FILE || local.SUPABASE_CONFIG_FILE ||
        (0, node_path_1.join)(process.env.ProgramData || "C:/ProgramData", "LabControlStudentAgent", "supabase.local.properties");
    const env = { ...readConfig(file), ...local, ...process.env };
    const { SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_KIOSK_EMAIL: email, SUPABASE_KIOSK_PASSWORD: password } = env;
    if (env.SUPABASE_URL !== project || !key?.startsWith("sb_publishable_") || !email || !password)
        throw new Error("Configure this computer's Intranet Quiz kiosk account.");
    return { key, email, password };
}
function createQuizClient() {
    let alternate;
    let token = "";
    let expires = 0;
    let student = "";
    let rules = [];
    let lease = 0;
    let pending = Promise.resolve();
    function serial(work) {
        const result = pending.then(work);
        pending = result.then(() => { }, () => { });
        return result;
    }
    async function post(path, body, key, bearer) {
        const response = await fetch(project + path, {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
            headers: { apikey: key, "Content-Type": "application/json",
                ...(bearer ? { Authorization: "Bearer " + bearer } : {}) },
            body: JSON.stringify(body)
        });
        if (!response.ok) {
            if (response.status === 401)
                token = "";
            throw new Error("Supabase request failed (HTTP " + response.status + "). Check kiosk enrollment.");
        }
        return response.status === 204 ? null : response.json();
    }
    async function authenticate() {
        const { key, email, password } = { ...credentials(), ...alternate };
        if (!token || Date.now() >= expires) {
            const auth = await post("/auth/v1/token?grant_type=password", { email, password }, key);
            if (!auth.access_token)
                throw new Error("Kiosk sign-in failed.");
            token = auth.access_token;
            expires = Date.now() + (auth.expires_in - 60) * 1000;
        }
        return key;
    }
    async function rpc(name, body) {
        const key = await authenticate();
        return post("/rest/v1/rpc/kiosk_" + name, body, key, token);
    }
    async function leave() {
        const id = student;
        student = "";
        lease = 0;
        rules = [];
        if (id)
            await rpc("leave_class", { p_student: id });
    }
    async function sync() {
        if (!student)
            return null;
        const start = Date.now();
        const args = { p_student: student };
        // This browser does not enforce Windows application policies.
        const state = await rpc("heartbeat", { ...args, p_applied: null, p_status: "PENDING" });
        if (!state.active || !(state.lease_seconds > 0)) {
            await leave();
            return null;
        }
        const rows = await rpc("device_website_rules", args);
        if (!Array.isArray(rows) || rows.some(r => typeof r.domain !== "string" ||
            !/^[a-z0-9.-]+$/i.test(r.domain) || typeof r.blocked !== "boolean"))
            throw new Error("Invalid website rules.");
        rules = rows.sort((a, b) => b.domain.length - a.domain.length);
        lease = start + Math.min(120, state.lease_seconds) * 1000;
        return rules.filter(r => !r.blocked).map(r => r.domain);
    }
    return {
        selectDevice: (email, password) => serial(async () => {
            if (student)
                throw new Error("Leave the active class before changing computers.");
            if (!!email !== !!password)
                throw new Error("Enter both the PC email and password.");
            const previous = alternate;
            alternate = email ? { email, password } : undefined;
            token = "";
            try {
                const pc = await rpc("seat_ping", {});
                if (!pc || typeof pc !== "string")
                    throw new Error("This account is not an enrolled computer.");
                return pc;
            }
            catch (error) {
                alternate = previous;
                token = "";
                throw error;
            }
        }),
        check: () => serial(async () => {
            await rpc("device_website_rules", { p_student: null });
            return "Connected";
        }),
        join: (code, name, roll) => serial(async () => {
            if (!code || !name || !roll || name.length > 120 || roll.length > 80)
                return { error: "Enter a class code, student name and roll number." };
            const result = await rpc("join_class", { p_code: code, p_name: name, p_roll: roll });
            if (result.error === "This code is unavailable on this computer.") {
                return { error: "Check the current join code. If the session is active, ask the administrator to verify this PC's permanent class assignment. Use PC setup to check the account." };
            }
            if (result.error)
                return { error: result.error };
            if (!result.student_session)
                throw new Error("Missing student session.");
            student = result.student_session;
            lease = 0;
            try {
                const sites = await sync();
                if (!sites)
                    throw new Error("Class ended.");
                return { name: result.class_code, sites };
            }
            catch (error) {
                await leave();
                throw error;
            }
        }),
        sync: () => serial(sync),
        leave: () => serial(leave),
        allows(url) {
            if (!student || Date.now() >= lease)
                return false;
            const host = new URL(url).hostname.toLowerCase();
            return rules.find(r => host === r.domain || host.endsWith("." + r.domain))?.blocked === false;
        }
    };
}
