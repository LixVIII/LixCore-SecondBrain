import { useEffect, useRef, useState } from "react";
import { setUiPref, useUiPrefs } from "../lib/uiPrefs";

/**
 * Météo de l'en-tête de l'accueil. Service Open-Meteo (gratuit, sans compte ni clé) :
 * seule la ville choisie (ses coordonnées) lui est envoyée. Rafraîchie toutes les 20 min,
 * gardée en cache pour un affichage immédiat.
 */
interface Now {
  temp: number;
  feels: number;
  code: number;
  day: boolean;
  wind: number;
  min: number;
  max: number;
  at: number;
}

const CACHE = "secondBrain.weatherCache";
const REFRESH = 20 * 60 * 1000;

type Kind = "sun" | "moon" | "partly" | "cloud" | "fog" | "rain" | "snow" | "storm";
const kindOf = (code: number, day: boolean): Kind =>
  code === 0 ? (day ? "sun" : "moon")
  : code <= 2 ? "partly"
  : code === 3 ? "cloud"
  : code <= 48 ? "fog"
  : code >= 95 ? "storm"
  : (code >= 71 && code <= 77) || code === 85 || code === 86 ? "snow"
  : "rain";
const LABEL: Record<Kind, string> = {
  sun: "Ensoleillé",
  moon: "Nuit claire",
  partly: "Éclaircies",
  cloud: "Couvert",
  fog: "Brouillard",
  rain: "Pluie",
  snow: "Neige",
  storm: "Orage",
};

/** Icône météo animée (traits fins, couleur du texte). */
function WeatherIcon({ kind }: { kind: Kind }) {
  const cloud = <path className="wx-cloud" d="M7.5 18.5h9a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 6.6 11.6 3.5 3.5 0 0 0 7.5 18.5z" />;
  return (
    <svg className={`wx-icon wx-${kind}`} viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {kind === "sun" && (
        <>
          <circle cx="12" cy="12" r="4" className="wx-sun-core" />
          <g className="wx-rays">
            <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
          </g>
        </>
      )}
      {kind === "moon" && <path className="wx-moon" d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />}
      {kind === "partly" && (
        <>
          <g className="wx-rays">
            <circle cx="8.5" cy="8.5" r="3" />
            <path d="M8.5 2.5v1.2M2.5 8.5h1.2M4.3 4.3l.9.9M12.7 4.3l-.9.9" />
          </g>
          {cloud}
        </>
      )}
      {(kind === "cloud" || kind === "fog") && cloud}
      {kind === "fog" && <path className="wx-fog" d="M5 21h10M9 22.8h10" />}
      {(kind === "rain" || kind === "storm" || kind === "snow") && <g transform="translate(0 -3)">{cloud}</g>}
      {kind === "rain" && (
        <g className="wx-drops">
          <path d="M9 18.5l-1 2.5M13 18.5l-1 2.5M17 18.5l-1 2.5" />
        </g>
      )}
      {kind === "snow" && (
        <g className="wx-flakes">
          <path d="M9 19.5h.01M13 21h.01M17 19.5h.01" strokeWidth={2.4} />
        </g>
      )}
      {kind === "storm" && <path className="wx-bolt" d="M12.5 16.5 10.5 20h3l-2 3.5" />}
    </svg>
  );
}

function readCache(): (Now & { key: string }) | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? "null");
  } catch {
    return null;
  }
}

export function HomeWeather() {
  const { weather } = useUiPrefs();
  const key = weather ? `${weather.lat},${weather.lon}` : "";
  const [now, setNow] = useState<Now | null>(() => {
    const c = readCache();
    return c && c.key === key ? c : null;
  });
  const [editing, setEditing] = useState(false);
  const [city, setCity] = useState("");
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!weather) return;
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      const c = readCache();
      if (c && c.key === key && Date.now() - c.at < REFRESH) {
        setNow(c);
        return;
      }
      try {
        const u =
          `https://api.open-meteo.com/v1/forecast?latitude=${weather.lat}&longitude=${weather.lon}` +
          `&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m` +
          `&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`;
        const r = await fetch(u);
        const j = await r.json();
        const n: Now = {
          temp: j.current.temperature_2m,
          feels: j.current.apparent_temperature,
          code: j.current.weather_code,
          day: j.current.is_day === 1,
          wind: j.current.wind_speed_10m,
          min: j.daily.temperature_2m_min[0],
          max: j.daily.temperature_2m_max[0],
          at: Date.now(),
        };
        if (!alive) return;
        setNow(n);
        try {
          localStorage.setItem(CACHE, JSON.stringify({ ...n, key }));
        } catch {
          /* rien */
        }
      } catch {
        /* hors ligne : on garde le dernier relevé */
      }
    };
    void load();
    const id = window.setInterval(() => void load(), REFRESH);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [weather, key]);

  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  const search = async () => {
    const q = city.trim();
    if (!q) return;
    setErr("");
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=fr&format=json`);
      const j = await r.json();
      const g = j.results?.[0];
      if (!g) {
        setErr("Ville introuvable");
        return;
      }
      setNow(null);
      setUiPref("weather", { name: g.name, lat: g.latitude, lon: g.longitude });
      setEditing(false);
      setCity("");
    } catch {
      setErr("Pas de connexion");
    }
  };

  if (editing || !weather) {
    if (!editing) {
      return (
        <button className="dz-wx-add" onClick={() => setEditing(true)}>
          <WeatherIcon kind="partly" /> Ajouter la météo
        </button>
      );
    }
    return (
      <div className="dz-wx-edit">
        <input
          ref={input}
          value={city}
          placeholder="Ta ville…"
          onChange={(e) => setCity(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void search();
            if (e.key === "Escape") setEditing(false);
          }}
        />
        <button onClick={() => void search()}>OK</button>
        {weather && (
          <button
            title="Retirer la météo"
            onClick={() => {
              setUiPref("weather", null);
              setEditing(false);
            }}
          >
            Retirer
          </button>
        )}
        {err && <span className="dz-wx-err">{err}</span>}
      </div>
    );
  }

  const kind = now ? kindOf(now.code, now.day) : "cloud";
  return (
    <button className="dz-wx" onClick={() => setEditing(true)} title={now ? `Ressenti ${Math.round(now.feels)}° · vent ${Math.round(now.wind)} km/h — clic pour changer de ville` : "Clic pour changer de ville"}>
      <WeatherIcon kind={kind} />
      <span className="dz-wx-main">
        <b>{now ? `${Math.round(now.temp)}°` : "—"}</b>
        <span>{now ? LABEL[kind] : "Chargement…"}</span>
      </span>
      <span className="dz-wx-side">
        <span>{weather.name}</span>
        {now && (
          <span>
            {Math.round(now.min)}° / {Math.round(now.max)}°
          </span>
        )}
      </span>
    </button>
  );
}
