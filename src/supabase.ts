import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config({ path: [path.resolve(".env"), path.resolve(__dirname, "../../.env")] });

interface ClassData {
  code: string;
  name: string;
  active?: boolean;
  whitelistedWebsites: string[];
}

async function lookupClass(code: string): Promise<ClassData | null> {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) {
    throw new Error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env.");
  }
  if (!key.startsWith("sb_publishable_")) {
    throw new Error("SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key.");
  }

  const endpoint = new URL("/rest/v1/rpc/lookup_browser_class", url);
  if (endpoint.protocol !== "https:") {
    throw new Error("SUPABASE_URL must use HTTPS.");
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ class_code: code }),
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || `Supabase request failed (HTTP ${response.status}).`);
  }
  return await response.json();
}

export async function testSupabaseConnection() {
  try {
    await lookupClass("");
    return { success: true, message: "Supabase class lookup is reachable." };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export const DEFAULT_WHITELISTED_WEBSITES = [
  "https://www.wikipedia.org",
  "https://www.khanacademy.org",
  "https://www.w3schools.com",
  "https://docs.google.com",
  "https://www.geogebra.org",
  "https://stackoverflow.com",
  "https://quizlet.com"
];

export const BUILTIN_FALLBACK_CLASSES: Record<string, { name: string; whitelistedWebsites: string[] }> = {
  "EDU101": {
    name: "Computer Science EDU101",
    whitelistedWebsites: DEFAULT_WHITELISTED_WEBSITES
  },
  "DEMO123": {
    name: "Demonstration Class DEMO123",
    whitelistedWebsites: [
      "https://www.wikipedia.org",
      "https://www.khanacademy.org",
      "https://www.w3schools.com",
      "https://docs.google.com"
    ]
  },
  "CSE1263": {
    name: "Computer Engineering CSE1263",
    whitelistedWebsites: [
      "https://www.wikipedia.org",
      "https://www.w3schools.com",
      "https://stackoverflow.com"
    ]
  }
};

export function getLocalFallbackClasses(): Record<string, { name: string; whitelistedWebsites: string[] }> {
  const fallback = { ...BUILTIN_FALLBACK_CLASSES };
  try {
    const candidates = [
      path.join(process.cwd(), "classes.json"),
      path.join(__dirname, "..", "..", "classes.json"),
      path.join(__dirname, "..", "classes.json"),
      path.join(__dirname, "classes.json")
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const content = fs.readFileSync(p, "utf-8");
        const parsed = JSON.parse(content);
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === "object") {
            fallback[k.toUpperCase()] = v as any;
          }
        }
        break;
      }
    }
  } catch (err) {
    console.warn("Could not read local classes.json:", err);
  }
  return fallback;
}

export async function verifyClassCode(classCode: string): Promise<{
  success: boolean;
  found: boolean;
  classData?: ClassData;
  message: string;
}> {
  const code = classCode.trim().toUpperCase();
  if (!code) {
    return { success: false, found: false, message: "Please enter a valid Class Code." };
  }

  let connectionError: string | undefined;
  try {
    const classData = await lookupClass(code);
    if (classData?.active === false) {
      return { success: true, found: false, message: `Class Code ${code} is inactive.` };
    }
    if (classData) {
      return { success: true, found: true, classData, message: `Class Code ${code} verified in Supabase.` };
    }
  } catch (error) {
    connectionError = error instanceof Error ? error.message : String(error);
  }

  const localClasses = getLocalFallbackClasses();
  if (Object.prototype.hasOwnProperty.call(localClasses, code)) {
    const localClass = localClasses[code];
    return {
      success: true,
      found: true,
      classData: {
        code,
        name: localClass.name || code,
        whitelistedWebsites: localClass.whitelistedWebsites || DEFAULT_WHITELISTED_WEBSITES,
      },
      message: `Class Code ${code} verified using the local configuration.`,
    };
  }
  if (connectionError) {
    return { success: false, found: false, message: `Supabase connection error. ${connectionError}` };
  }
  return { success: true, found: false, message: `Class Code ${code} is unregistered.` };
}
