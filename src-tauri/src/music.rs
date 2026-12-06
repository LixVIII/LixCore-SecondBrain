//! Mini-lecteur universel : lit et pilote la musique de N'IMPORTE quelle app (Spotify, Deezer,
//! YouTube Music dans le navigateur, Apple Music…) via les commandes multimédia de Windows
//! (System Media Transport Controls). Aucun compte ni clé : c'est ce que Windows affiche déjà
//! dans son panneau de volume.

use serde::Serialize;

#[derive(Serialize, Clone, Default)]
pub struct NowPlaying {
    /// Application qui joue (identifiant Windows, ex. « Spotify.exe », « MSEdge »).
    app: String,
    title: String,
    artist: String,
    album: String,
    playing: bool,
    position_ms: u64,
    duration_ms: u64,
    /// Pochette en data URL (seulement quand le morceau change, sinon None).
    thumb: Option<String>,
    /// Identifiant du morceau (pour savoir si la pochette a changé).
    key: String,
    /// Lecture aléatoire active (None : l'app ne le dit pas).
    shuffle: Option<bool>,
    /// Répétition : "none", "track" (le morceau) ou "list" (la playlist) ; None si inconnue.
    repeat: Option<String>,
    /// Ce que l'app accepte de piloter depuis Windows.
    can_shuffle: bool,
    can_repeat: bool,
    can_seek: bool,
}

#[cfg(windows)]
mod imp {
    use super::NowPlaying;
    use std::sync::Mutex;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Media::MediaPlaybackAutoRepeatMode as Repeat;
    use windows::Storage::Streams::DataReader;

    static LAST_KEY: Mutex<String> = Mutex::new(String::new());

    fn b64(data: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
        for c in data.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            out.push(T[(n >> 18) as usize & 63] as char);
            out.push(T[(n >> 12) as usize & 63] as char);
            out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
            out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
        }
        out
    }

    /// Type d'image deviné d'après les premiers octets (quand l'app ne l'annonce pas).
    fn sniff_mime(buf: &[u8]) -> &'static str {
        match buf {
            [0xFF, 0xD8, ..] => "image/jpeg",
            [0x89, b'P', b'N', b'G', ..] => "image/png",
            [b'G', b'I', b'F', ..] => "image/gif",
            [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "image/webp",
            _ => "image/png",
        }
    }

    pub fn now() -> windows::core::Result<Option<NowPlaying>> {
        let manager = Manager::RequestAsync()?.join()?;
        let Ok(session) = manager.GetCurrentSession() else { return Ok(None) };
        let props = session.TryGetMediaPropertiesAsync()?.join()?;
        let title = props.Title()?.to_string();
        if title.is_empty() {
            return Ok(None);
        }
        let artist = props.Artist()?.to_string();
        let album = props.AlbumTitle().map(|s| s.to_string()).unwrap_or_default();
        let app = session.SourceAppUserModelId().map(|s| s.to_string()).unwrap_or_default();
        let info = session.GetPlaybackInfo().ok();
        let playing = info.as_ref().and_then(|i| i.PlaybackStatus().ok()).map(|s| s == Status::Playing).unwrap_or(false);
        let shuffle = info.as_ref().and_then(|i| i.IsShuffleActive().ok()).and_then(|r| r.Value().ok());
        let repeat = info.as_ref().and_then(|i| i.AutoRepeatMode().ok()).and_then(|r| r.Value().ok()).map(|m| {
            match m {
                Repeat::Track => "track",
                Repeat::List => "list",
                _ => "none",
            }
            .to_string()
        });
        let controls = info.as_ref().and_then(|i| i.Controls().ok());
        let can = |f: &dyn Fn(&windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackControls) -> windows::core::Result<bool>| {
            controls.as_ref().and_then(|c| f(c).ok()).unwrap_or(false)
        };
        let can_shuffle = can(&|c| c.IsShuffleEnabled());
        let can_repeat = can(&|c| c.IsRepeatEnabled());
        let can_seek = can(&|c| c.IsPlaybackPositionEnabled());
        let (position_ms, duration_ms) = session
            .GetTimelineProperties()
            .map(|t| {
                let pos = t.Position().map(|d| d.Duration).unwrap_or(0).max(0) as u64 / 10_000;
                let end = t.EndTime().map(|d| d.Duration).unwrap_or(0).max(0) as u64 / 10_000;
                (pos, end)
            })
            .unwrap_or((0, 0));

        // Pochette : lue seulement quand le morceau change (évite de la relire toutes les 2 s)
        let key = format!("{app}|{title}|{artist}");
        let mut thumb = None;
        let mut last = LAST_KEY.lock().unwrap();
        if *last != key {
            if let Ok(stream_ref) = props.Thumbnail() {
                if let Ok(stream) = stream_ref.OpenReadAsync().and_then(|op| op.join()) {
                    let size = stream.Size().unwrap_or(0).min(4_000_000) as u32;
                    if size > 0 {
                        if let Ok(reader) = DataReader::CreateDataReader(&stream) {
                            if reader.LoadAsync(size).and_then(|op| op.join()).is_ok() {
                                let mut buf = vec![0u8; size as usize];
                                if reader.ReadBytes(&mut buf).is_ok() {
                                    // Certaines apps annoncent une liste (« image/jpeg,image/jpe,image/jpg ») : on garde le premier type
                                    let mime = stream
                                        .ContentType()
                                        .map(|s| s.to_string())
                                        .ok()
                                        .and_then(|s| s.split([',', ';']).next().map(|m| m.trim().to_string()))
                                        .filter(|s| s.starts_with("image/"))
                                        .unwrap_or_else(|| sniff_mime(&buf).into());
                                    thumb = Some(format!("data:{mime};base64,{}", b64(&buf)));
                                }
                            }
                        }
                    }
                }
            }
            *last = key.clone();
        }

        Ok(Some(NowPlaying { app, title, artist, album, playing, position_ms, duration_ms, thumb, key, shuffle, repeat, can_shuffle, can_repeat, can_seek }))
    }

    pub fn control(action: &str) -> windows::core::Result<bool> {
        let manager = Manager::RequestAsync()?.join()?;
        let Ok(session) = manager.GetCurrentSession() else { return Ok(false) };
        let op = match action {
            "next" => session.TrySkipNextAsync()?,
            "prev" => session.TrySkipPreviousAsync()?,
            // Aléatoire : bascule
            "shuffle" => {
                let on = session.GetPlaybackInfo()?.IsShuffleActive().and_then(|r| r.Value()).unwrap_or(false);
                session.TryChangeShuffleActiveAsync(!on)?
            }
            // Répétition : aucune → playlist → morceau → aucune
            "repeat" => {
                let cur = session.GetPlaybackInfo()?.AutoRepeatMode().and_then(|r| r.Value()).unwrap_or(Repeat::None);
                let next = match cur {
                    Repeat::None => Repeat::List,
                    Repeat::List => Repeat::Track,
                    _ => Repeat::None,
                };
                session.TryChangeAutoRepeatModeAsync(next)?
            }
            _ => session.TryTogglePlayPauseAsync()?,
        };
        op.join()
    }

    /// Avance / recule dans le morceau (position en millisecondes).
    pub fn seek(position_ms: u64) -> windows::core::Result<bool> {
        let manager = Manager::RequestAsync()?.join()?;
        let Ok(session) = manager.GetCurrentSession() else { return Ok(false) };
        session.TryChangePlaybackPositionAsync(position_ms as i64 * 10_000)?.join()
    }

    /// La prochaine lecture renverra de nouveau la pochette (ex. : le lecteur vient de s'afficher).
    pub fn reset_thumb() {
        LAST_KEY.lock().unwrap().clear();
    }

    /// Volume général de Windows (haut-parleurs / casque par défaut).
    fn endpoint() -> windows::core::Result<windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume> {
        use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
            dev.Activate(CLSCTX_ALL, None)
        }
    }

    pub fn volume() -> windows::core::Result<(f32, bool)> {
        let v = endpoint()?;
        unsafe { Ok((v.GetMasterVolumeLevelScalar()?, v.GetMute()?.as_bool())) }
    }

    pub fn set_volume(level: Option<f32>, muted: Option<bool>) -> windows::core::Result<()> {
        let v = endpoint()?;
        unsafe {
            if let Some(l) = level {
                v.SetMasterVolumeLevelScalar(l.clamp(0.0, 1.0), std::ptr::null())?;
                // Remonter le son enlève la sourdine
                if l > 0.0 && muted.is_none() {
                    v.SetMute(false, std::ptr::null())?;
                }
            }
            if let Some(m) = muted {
                v.SetMute(m, std::ptr::null())?;
            }
        }
        Ok(())
    }

    /* ----- Volume de l'app qui joue (mélangeur de volume de Windows) ----- */

    /// Nom de l'exécutable d'un processus, en minuscules et sans « .exe ».
    fn process_stem(pid: u32) -> Option<String> {
        use windows::core::PWSTR;
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 520];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
            let _ = CloseHandle(h);
            if !ok {
                return None;
            }
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            let file = path.rsplit(['\\', '/']).next().unwrap_or("").to_lowercase();
            Some(file.trim_end_matches(".exe").to_string())
        }
    }

    /// Lettres et chiffres seulement (« YouTube Music.exe » → « youtubemusic »).
    fn alnum(s: &str) -> String {
        s.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase()
    }

    /// L'app annoncée à Windows (« Spotify.exe », « com.github.th-ch.youtube-music »,
    /// « SpotifyAB.SpotifyMusic_…!Spotify »…) correspond-elle à cet exécutable ?
    pub(super) fn matches(app: &str, stem: &str) -> bool {
        let a = alnum(app.trim_end_matches(".exe").trim_end_matches(".EXE"));
        let s = alnum(stem);
        if s.len() < 3 || a.is_empty() {
            return false;
        }
        a == s || a.contains(&s) || (a.len() >= 4 && s.contains(&a))
    }

    /// Réglages de volume des sons de l'app qui joue (souvent plusieurs : une app Electron ou
    /// un navigateur a plusieurs processus).
    fn app_sessions(app: &str) -> windows::core::Result<Vec<windows::Win32::Media::Audio::ISimpleAudioVolume>> {
        use windows::core::Interface;
        use windows::Win32::Media::Audio::{eMultimedia, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
        let mut out = Vec::new();
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
            let mgr: IAudioSessionManager2 = dev.Activate(CLSCTX_ALL, None)?;
            let list = mgr.GetSessionEnumerator()?;
            for i in 0..list.GetCount()? {
                let Ok(ctl) = list.GetSession(i) else { continue };
                let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() else { continue };
                let pid = ctl2.GetProcessId().unwrap_or(0);
                if pid == 0 {
                    continue; // sons système
                }
                let Some(stem) = process_stem(pid) else { continue };
                if matches(app, &stem) {
                    if let Ok(v) = ctl.cast::<ISimpleAudioVolume>() {
                        out.push(v);
                    }
                }
            }
        }
        Ok(out)
    }

    /// Volume (0 à 1) et sourdine de l'app ; None si Windows ne lui connaît pas de son.
    pub fn app_volume(app: &str) -> windows::core::Result<Option<(f32, bool)>> {
        let Some(v) = app_sessions(app)?.into_iter().next() else { return Ok(None) };
        unsafe { Ok(Some((v.GetMasterVolume()?, v.GetMute()?.as_bool()))) }
    }

    pub fn set_app_volume(app: &str, level: Option<f32>, muted: Option<bool>) -> windows::core::Result<bool> {
        let list = app_sessions(app)?;
        for v in &list {
            unsafe {
                if let Some(l) = level {
                    v.SetMasterVolume(l.clamp(0.0, 1.0), std::ptr::null())?;
                    if l > 0.0 && muted.is_none() {
                        v.SetMute(false, std::ptr::null())?;
                    }
                }
                if let Some(m) = muted {
                    v.SetMute(m, std::ptr::null())?;
                }
            }
        }
        Ok(!list.is_empty())
    }
}

/// Volume de l'app qui joue (mélangeur de volume de Windows), sans toucher au volume du PC.
/// None : Windows ne lui connaît pas encore de son (rien n'est sorti depuis son ouverture).
#[tauri::command]
pub async fn media_app_volume(app: String) -> Result<Option<Volume>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            imp::app_volume(&app).map(|o| o.map(|(level, muted)| Volume { level, muted })).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("Indisponible".into())
    }
}

/// Règle le volume (0 à 1) et/ou la sourdine de l'app qui joue. false : app introuvable.
#[tauri::command]
pub async fn media_set_app_volume(app: String, level: Option<f32>, muted: Option<bool>) -> Result<bool, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || imp::set_app_volume(&app, level, muted).map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (app, level, muted);
        Err("Indisponible".into())
    }
}

#[derive(Serialize)]
pub struct Volume {
    level: f32,
    muted: bool,
}

/// Volume général de Windows (0 à 1) et sourdine.
#[tauri::command]
pub async fn media_volume() -> Result<Volume, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| imp::volume().map(|(level, muted)| Volume { level, muted }).map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Err("Indisponible".into())
    }
}

/// Règle le volume général (0 à 1) et/ou la sourdine.
#[tauri::command]
pub async fn media_set_volume(level: Option<f32>, muted: Option<bool>) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || imp::set_volume(level, muted).map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (level, muted);
        Err("Indisponible".into())
    }
}

/// Morceau en cours (None : rien ne joue / aucune app multimédia ouverte).
#[tauri::command]
pub async fn media_now(fresh: Option<bool>) -> Result<Option<NowPlaying>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            if fresh.unwrap_or(false) {
                imp::reset_thumb();
            }
            imp::now().map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = fresh;
        Ok(None)
    }
}

/// Lecture / pause, piste suivante, précédente.
#[tauri::command]
pub async fn media_control(action: String) -> Result<bool, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || imp::control(&action).map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = action;
        Ok(false)
    }
}

/// Va à une position du morceau (millisecondes).
#[tauri::command]
pub async fn media_seek(position_ms: u64) -> Result<bool, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || imp::seek(position_ms).map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = position_ms;
        Ok(false)
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::imp::matches;

    #[test]
    fn retrouve_l_app_qui_joue() {
        assert!(matches("Spotify.exe", "spotify"));
        assert!(matches("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "spotify"));
        assert!(matches("com.github.th-ch.youtube-music", "youtube music"));
        assert!(matches("ytmdesktop.exe", "ytmdesktop"));
        assert!(matches("Chrome", "chrome"));
        assert!(matches("MSEdge", "msedge"));
        assert!(!matches("Spotify.exe", "chrome"));
        assert!(!matches("Chrome", "explorer"));
    }
}
