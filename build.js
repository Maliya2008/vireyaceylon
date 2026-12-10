import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, "dist");

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

function copyFile(srcRel, destRel) {
  const src = path.join(__dirname, srcRel);
  const dest = path.join(distDir, destRel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required build source file: ${srcRel}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

// Primary HTML entry points
copyFile("vireyaceylon.html", "index.html");
copyFile("vision.html", "vision.html");
copyFile("packages.html", "packages.html");
copyFile("gallery.html", "gallery.html");
copyFile("contact.html", "contact.html");
copyFile("admin.html", "admin.html");
copyFile("vision.html", "vision.html");
copyFile("packages.html", "packages.html");
copyFile("gallery.html", "gallery.html");
copyFile("contact.html", "contact.html");

// Shared site styles and client scripts
copyFile("public/assets/site.css", "assets/site.css");
copyFile("public/assets/site-manifest.js", "assets/site-manifest.js");
copyFile("public/assets/site.js", "assets/site.js");
copyFile("public/assets/site-cms.js", "assets/site-cms.js");

// Firebase client runtime & public project config
copyFile("firebase-client.js", "firebase-client.js");
copyFile("firebase-applet-config.json", "firebase-applet-config.json");

// Local animation & smooth-scroll vendor assets (matches server.js /vendor mounts)
copyFile("node_modules/gsap/dist/gsap.min.js", "vendor/gsap/gsap.min.js");
copyFile(
  "node_modules/gsap/dist/ScrollTrigger.min.js",
  "vendor/gsap/ScrollTrigger.min.js"
);
copyFile("node_modules/lenis/dist/lenis.min.js", "vendor/lenis/lenis.min.js");
copyFile("node_modules/lenis/dist/lenis.css", "vendor/lenis/lenis.css");

// Static brand logo & favicon assets
copyFile(
  "public/assets/aistudio/logo_f1322ed5.png",
  "assets/aistudio/logo_f1322ed5.png"
);
copyFile(
  "public/assets/aistudio/logo__1__dddeb6ca.png",
  "assets/aistudio/logo__1__dddeb6ca.png"
);

console.log("Static deployment bundle written to ./dist");
