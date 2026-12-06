import { useEffect, useRef, useState } from "react";
import { avatarColor, initials, mailApi, mailDate, requestOpenMail, type MailAccount, type MailSummary } from "../lib/mail";

/**
 * Widget « Mails » de l'accueil : non lus et derniers mails de tes boîtes Gmail.
 * Un clic ouvre l'onglet Mails directement sur ce mail. Relu toutes les 3 minutes.
 * Le nombre de mails affichés suit la hauteur du bloc (agrandis-le pour en voir plus).
 */
export function HomeMail({ onOpen }: { onOpen: () => void }) {
  const [accounts, setAccounts] = useState<MailAccount[] | null>(null);
  const [mails, setMails] = useState<MailSummary[]>([]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  // Nombre de lignes qui tiennent dans la hauteur disponible
  const box = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(6);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ROW = 44; // hauteur d'une ligne (avatar + 2 lignes de texte + espace)
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setRows(Math.max(1, Math.floor(el.clientHeight / ROW))));
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [accounts?.length]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const accs = await mailApi.accounts();
        if (!alive) return;
        setAccounts(accs);
        const lists = await Promise.all(accs.map((a) => mailApi.list(a.id, "inbox", undefined, 30).catch(() => [] as MailSummary[])));
        if (!alive) return;
        setMails(lists.flat().sort((a, b) => b.date - a.date));
        setErr("");
      } catch (e) {
        if (alive) setErr(String(e));
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 3 * 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  if (accounts && accounts.length === 0) {
    return (
      <div className="hm-empty">
        <p className="dz-empty">Réunis tes boîtes Gmail ici : non lus, derniers mails, en un coup d'œil.</p>
        <button className="hm-connect" onClick={onOpen}>
          Connecter Gmail
        </button>
      </div>
    );
  }
  const byId = new Map((accounts ?? []).map((a) => [a.id, a]));
  const unread = mails.filter((m) => !m.seen).length;
  const shown = [...mails.filter((m) => !m.seen), ...mails.filter((m) => m.seen)].slice(0, rows);

  return (
    <div className="hm">
      <div className="hm-head">
        <b className={unread ? "is-unread" : ""}>{unread}</b>
        <span>{unread > 1 ? "non lus" : "non lu"}</span>
        <button className="dz-link ml-auto" onClick={onOpen}>
          Tout voir
        </button>
      </div>
      {err && <p className="dz-empty">{err}</p>}
      <div className="hm-box" ref={box}>
      {loading && !mails.length ? (
        <p className="dz-empty">Chargement…</p>
      ) : !mails.length ? (
        <p className="dz-empty">Boîte de réception vide.</p>
      ) : (
        <ul className="hm-list">
          {shown.map((m) => {
            const a = byId.get(m.account);
            return (
              <li key={`${m.account}:${m.uid}`}>
                <button
                  className={m.seen ? "" : "is-unread"}
                  onClick={() => {
                    requestOpenMail(m);
                    onOpen();
                  }}
                  title={`${m.from_name || m.from_addr} — ${m.subject}`}
                >
                  <span className="hm-avatar" style={{ background: avatarColor(m.from_addr || m.from_name) }}>
                    {initials(m.from_name || m.from_addr)}
                  </span>
                  <span className="hm-main">
                    <span className="hm-top">
                      <span className="hm-from">{m.from_name || m.from_addr}</span>
                      <span className="hm-date">{mailDate(m.date)}</span>
                    </span>
                    <span className="hm-subject">{m.subject || "(sans objet)"}</span>
                  </span>
                  {a && byId.size > 1 && <span className="hm-acc" style={{ background: a.color }} title={a.name} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </div>
  );
}
