import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "@/App";
import { config } from "@/config";
import { langOf, setLang } from "@/i18n";
import { applyTheme, storedTheme } from "@/theme/tokens";
import "./index.css";

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

applyTheme(storedTheme(storage()));
document.title = config.brandName;

const root = document.getElementById("root");
if (!root) throw new Error("falta #root");

// Motion (T8b): `LazyMotion` con `domAnimation` y componentes `m` (menos JS inicial; `strict` impide
// colar un `motion.*` completo). `reducedMotion="user"`: con `prefers-reduced-motion` no se anima.
const start = () =>
  createRoot(root).render(
    <StrictMode>
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="user">
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </MotionConfig>
      </LazyMotion>
    </StrictMode>,
  );

// Idioma de la ruta (VS-I18N-1). En español no hay que esperar nada; en inglés, sus textos. Sin
// `await` de nivel superior: con él, Rollup parte en trozos lo que comparten la entrada y las
// pantallas diferidas, y el JS inicial crecía 14 KB gzip.
const lang = langOf(window.location.pathname);
document.documentElement.lang = lang;
if (lang === "es") start();
else void setLang(lang).then(start, start);
