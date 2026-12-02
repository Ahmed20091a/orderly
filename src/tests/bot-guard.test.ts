import { describe, expect, it } from "vitest";
import { isProbePath, isScannerUa } from "@/lib/bot-guard";

describe("bot guard", () => {
  it("blocks known scanner user agents", () => {
    for (const ua of [
      "sqlmap/1.7.2#stable (https://sqlmap.org)",
      "Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)",
      "Acunetix-Web-Scanner",
      "Nessus SOAP",
      "OpenVAS",
      "Nuclei - Open-source project (github.com/projectdiscovery/nuclei)",
      "masscan/1.3 (https://github.com/robertdavidgraham/masscan)",
      "WPScan v3.8.22",
      "gobuster/3.5",
      "FFUF v2.1",
      "hydra",
      "zgrab/0.x",
    ]) {
      expect(isScannerUa(ua), ua).toBe(true);
    }
  });

  it("never blocks real users or legitimate crawlers", () => {
    for (const ua of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)",
      "Mozilla/5.0 (compatible; Applebot/0.1; +http://www.apple.com/go/applebot)",
      "WhatsApp/2.23",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Twitterbot/1.0",
      "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
    ]) {
      expect(isScannerUa(ua), ua).toBe(false);
    }
    expect(isScannerUa(null)).toBe(false);
  });

  it("blocks classic probe paths", () => {
    for (const p of [
      "/.env",
      "/.git/config",
      "/wp-login.php",
      "/wp-admin/setup-config.php",
      "/wordpress/wp-includes/wlwmanifest.xml",
      "/xmlrpc.php",
      "/phpmyadmin/index.php",
      "/adminer.php",
      "/cgi-bin/luci",
      "/boaform/admin/formLogin",
      "/manager/html",
      "/actuator/env",
      "/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php",
      "/config.php",
      "/composer.json",
      "/backup.sql",
      "/shell.bak",
    ]) {
      expect(isProbePath(p), p).toBe(true);
    }
  });

  it("never blocks the app's own public paths", () => {
    for (const p of [
      "/",
      "/s/paytest3",
      "/register",
      "/login",
      "/contact",
      "/terms",
      "/privacy",
      "/stores",
      "/track/abc123",
      "/sitemap.xml",
      "/robots.txt",
      "/og.png",
      "/icon.svg",
      "/.well-known/acme-challenge/token123",
      "/.well-known/security.txt",
    ]) {
      expect(isProbePath(p), p).toBe(false);
    }
  });
});
