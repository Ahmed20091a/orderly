/**
 * Defensive bot guard: refuses well-known security-scanner user agents and classic
 * probe paths (WordPress/PHP/config-file fishing) before they reach the app.
 * Pure matching only — blocklist-based, so real browsers and legitimate crawlers
 * (Googlebot, Bingbot, DuckDuckBot, Applebot, Meta/Twitter/X previews, WhatsApp)
 * are never matched. Never add a token that can appear in a normal browser UA.
 */

const SCANNER_UA_TOKENS = [
  "sqlmap",
  "nikto",
  "acunetix",
  "netsparker",
  "nessus",
  "openvas",
  "qualysguard",
  "appscan",
  "nuclei",
  "wpscan",
  "masscan",
  "zgrab",
  "nmap",
  "dirbuster",
  "gobuster",
  "feroxbuster",
  "ffuf",
  "wfuzz",
  "hydra",
  "metasploit",
  "arachni",
  "skipfish",
  "w3af",
  "havij",
  "dotdotpwn",
  "commix",
  "jaeles",
  "vega/",
  "owasp zap",
  "zap/",
];

/** True when the user agent belongs to a known offensive scanner. */
export function isScannerUa(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return SCANNER_UA_TOKENS.some((token) => ua.includes(token));
}

const PROBE_PATHS: RegExp[] = [
  /^\/\.env/i,
  /^\/\.git/i,
  /^\/\.svn/i,
  /^\/\.hg/i,
  /^\/\.aws/i,
  /^\/\.ssh/i,
  /^\/\.npm/i,
  /^\/\.composer/i,
  /^\/\.well-known\/(?!acme-challenge\/|security\.txt$).*/i, // ACME (TLS renewals) and security.txt must stay reachable
  /^\/wp-(admin|login|content|includes|config)/i,
  /^\/wordpress/i,
  /^\/xmlrpc\.php/i,
  /^\/phpmyadmin/i,
  /^\/pma\//i,
  /^\/mysql/i,
  /^\/adminer/i,
  /^\/cgi-bin/i,
  /^\/boaform/i,
  /^\/hudson/i,
  /^\/jenkins/i,
  /^\/manager\/html/i,
  /^\/solr/i,
  /^\/actuator/i,
  /^\/_profiler/i,
  /^\/telescope/i,
  /^\/vendor\//i,
  /^\/node_modules\//i,
  /^\/config\.(php|json|yml|yaml|xml|ini)/i,
  /^\/composer\.(json|lock)/i,
  /^\/package(-lock)?\.json/i,
  /^\/yarn\.lock/i,
  /^\/docker-compose/i,
  /^\/\.docker/i,
  /\.(php|asp|aspx|jsp|cgi|pl|bak|old|sql|sqlite|log|ini|sh)$/i,
];

/** True for classic vulnerability-scanner probe paths. The site has none of these. */
export function isProbePath(pathname: string): boolean {
  return PROBE_PATHS.some((re) => re.test(pathname));
}
