// Test-environment helper only: points Playwright at the system Chrome. Does not touch the test file.
import { chromium } from "playwright";
const orig = chromium.launch.bind(chromium);
chromium.launch = (opts = {}) => orig({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"], ...opts });
