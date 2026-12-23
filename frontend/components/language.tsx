"use client";
import { useEffect, useSyncExternalStore } from "react";
import { Languages } from "lucide-react";

const key = "writing-language";
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(key, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(key, listener);
  };
}
function current() {
  try {
    return localStorage.getItem(key) === "en";
  } catch {
    return false;
  }
}
export function useEnglish() {
  return useSyncExternalStore(subscribe, current, () => false);
}
export function LanguageSwitch() {
  const en = useEnglish();
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "zh-CN";
    return () => {
      document.documentElement.lang = "zh-CN";
    };
  }, [en]);
  return (
    <button
      type="button"
      className="language-switch"
      onClick={() => {
        localStorage.setItem(key, en ? "zh" : "en");
        window.dispatchEvent(new Event(key));
      }}
    >
      <Languages size={16} />
      {en ? "中文" : "English"}
    </button>
  );
}
