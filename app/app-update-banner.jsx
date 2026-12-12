"use client";

import { useCallback, useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { NativeStaff } from "../lib/native-staff-plugin.js";
import styles from "./app-update-banner.module.css";

const RELEASES_URL = "https://nighters.in/android/latest.json";

function isValidUpdate(update) {
  if (!update || !Number.isSafeInteger(update.versionCode) || update.versionCode < 1 ||
      typeof update.versionName !== "string" ||
      typeof update.apkUrl !== "string" ||
      typeof update.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(update.sha256) ||
      !Number.isSafeInteger(update.minimumUpdaterBuild)) return false;
  const apkUrl = new URL(update.apkUrl, RELEASES_URL);
  return apkUrl.protocol === "https:" &&
    apkUrl.hostname === "nighters.in" &&
    (apkUrl.port === "" || apkUrl.port === "443") &&
    apkUrl.pathname.startsWith("/android/releases/");
}

export default function AppUpdateBanner() {
  const [update, setUpdate] = useState(null);
  const [build, setBuild] = useState(0);
  const [downloadStatus, setDownloadStatus] = useState("idle");
  const [message, setMessage] = useState("");

  const checkForUpdate = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const [info, response] = await Promise.all([
        App.getInfo(),
        fetch(RELEASES_URL, { cache: "no-store" })
      ]);
      if (!response.ok) throw new Error(`Update service returned ${response.status}.`);
      const latest = await response.json();
      if (!isValidUpdate(latest)) throw new Error("The update information is invalid.");
      const currentBuild = Number(info.build);
      if (!Number.isSafeInteger(currentBuild) || currentBuild < 1) {
        throw new Error("Could not read the installed app version.");
      }
      setBuild(currentBuild);
      setUpdate(latest.versionCode > currentBuild ? latest : null);
      setMessage("");
    } catch (error) {
      console.error("Could not check for a Nighters app update.", error);
    }
  }, []);

  useEffect(() => {
    void checkForUpdate();
    let active = true;
    let listener;
    App.addListener("appStateChange", ({ isActive }) => {
      if (active && isActive) void checkForUpdate();
    }).then((handle) => {
      listener = handle;
      if (!active) void handle.remove();
    });
    return () => {
      active = false;
      if (listener) void listener.remove();
    };
  }, [checkForUpdate]);

  useEffect(() => {
    if (!update || downloadStatus !== "downloading") return undefined;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const result = await NativeStaff.getUpdateDownloadStatus();
        if (!active) return;
        if (result.status === "downloaded") {
          setDownloadStatus("downloaded");
          setMessage("Update downloaded. Install it to finish.");
        } else if (result.status === "failed") {
          setDownloadStatus("idle");
          setMessage(result.message || "The update download failed. Try again.");
        } else if (Number.isFinite(result.progress)) {
          setMessage(`Downloading update… ${Math.round(result.progress)}%`);
        }
      } catch (error) {
        if (active) {
          setDownloadStatus("idle");
          setMessage(error.message || "Could not check update download status.");
        }
      }
    }, 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [downloadStatus, update]);

  async function downloadUpdate() {
    if (!update || downloadStatus === "downloading") return;
    setDownloadStatus("downloading");
    setMessage("Starting secure download…");
    try {
      await NativeStaff.downloadUpdate({
        url: new URL(update.apkUrl, RELEASES_URL).toString(),
        sha256: update.sha256,
        versionCode: update.versionCode
      });
    } catch (error) {
      setDownloadStatus("idle");
      setMessage(error.message || "Could not start the update download.");
    }
  }

  async function installUpdate() {
    if (!update) return;
    try {
      const result = await NativeStaff.installDownloadedUpdate({
        sha256: update.sha256,
        versionCode: update.versionCode
      });
      if (result.needsPermission) {
        setMessage("Allow Nighters to install apps in Android settings, then return and tap Install update again.");
      } else {
        setMessage("Confirm the update in Android’s installer.");
      }
    } catch (error) {
      setMessage(error.message || "Could not open the Android installer.");
    }
  }

  if (!Capacitor.isNativePlatform() || !update) return null;

  const requiresReinstall = build < update.minimumUpdaterBuild;
  return (
    <aside className={styles.banner} aria-live="polite">
      <div className={styles.copy}>
        <strong>Nighters {update.versionName} is available</strong>
        {requiresReinstall && (
          <span>
            One-time setup: download this release, uninstall the old test app, then install the APK from Downloads.
            Future updates can be installed from here.
          </span>
        )}
        {message && <span>{message}</span>}
      </div>
      {requiresReinstall ? (
        <a
          className={styles.button}
          href={new URL(update.apkUrl, RELEASES_URL).toString()}
          download
        >
          Download APK
        </a>
      ) : downloadStatus === "downloaded" ? (
        <button className={styles.button} onClick={installUpdate}>Install update</button>
      ) : (
        <button
          className={styles.button}
          onClick={downloadUpdate}
          disabled={downloadStatus === "downloading"}
        >
          {downloadStatus === "downloading" ? "Downloading…" : "Download update"}
        </button>
      )}
    </aside>
  );
}
