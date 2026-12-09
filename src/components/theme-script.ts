export const THEME_KEY = "jarvis.theme";

/** Runs before first paint so a saved light choice never flashes dark. */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="light")document.documentElement.classList.add("light")}catch(e){}`;
