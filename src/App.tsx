import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { translations, type Lang } from './i18n';

type Channel = {
  id: string;
  name: string;
  handle: string;
  owner_id: string;
  description: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  created_at: string;
};

type Video = {
  id: string;
  title: string;
  description: string | null;
  video_url: string;
  storage_path: string | null;
  views_count: number;
  is_short: boolean;
  published_at: string;
  channel_id: string;
  channels?: { name: string; handle: string; avatar_url?: string | null } | null;
};

const categoriesMap = {
  ar: ['الكل', 'تكنولوجيا', 'موسيقى', 'رياضة', 'ترفيه', 'أخبار'],
  en: ['All', 'Tech', 'Music', 'Sports', 'Entertainment', 'News'],
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [piUsername, setPiUsername] = useState(localStorage.getItem('piUsername') || '');
  const [videos, setVideos] = useState<Video[]>([]);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [activeCategory, setActiveCategory] = useState('الكل');
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isShort, setIsShort] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [playing, setPlaying] = useState<Video | null>(null);
  const [page, setPage] = useState<'home' | 'create' | 'profile'>('home');
  const [lang, setLang] = useState<Lang>(() =>
    (localStorage.getItem('pitube-lang') as Lang) || 'ar'
  );
  const t = translations[lang];

  // حالات الإعجابات
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [userLikes, setUserLikes] = useState<Set<string>>(new Set());

  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    localStorage.setItem('pitube-lang', lang);
    setActiveCategory(categoriesMap[lang][0]);
  }, [lang]);

  const toggleLang = () => setLang(lang === 'ar' ? 'en' : 'ar');

  useEffect(() => {
    if (window.Pi) {
      try {
        window.Pi.init({
          version: '2.0',
          sandbox: import.meta.env.VITE_PI_SANDBOX === 'true'
        });
      } catch (error) {
        console.error('Pi SDK init error', error);
      }
    }

    supabase.auth.getSession().then(({ data }) => setSession(data.session));

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    loadVideos();

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session?.user) {
      loadChannel(session.user.id);
      loadUserLikes(session.user.id);
    } else {
      setChannel(null);
      setUserLikes(new Set());
    }
  }, [session]);

  useEffect(() => {
    if (videos.length > 0) {
      loadLikeCounts(videos.map(v => v.id));
    }
  }, [videos]);

  async function loadChannel(userId: string) {
    const { data, error } = await supabase
      .from('channels')
      .select('*')
      .eq('owner_id', userId)
      .maybeSingle();

    if (error) {
      console.error('loadChannel error:', error.message);
      return;
    }
    setChannel(data);
  }

  async function loadVideos() {
    const { data, error } = await supabase
      .from('videos')
      .select('*, channels(name, handle, avatar_url)')
      .order('published_at', { ascending: false });

    if (error) {
      console.error('loadVideos error:', error.message);
      return;
    }
    setVideos(data || []);
  }

  async function loadLikeCounts(videoIds: string[]) {
    const { data, error } = await supabase
      .from('likes')
      .select('video_id')
      .in('video_id', videoIds);

    if (error) {
      console.error('loadLikeCounts error:', error.message);
      return;
    }

    const counts: Record<string, number> = {};
    (data || []).forEach((row: any) => {
      counts[row.video_id] = (counts[row.video_id] || 0) + 1;
    });
    setLikeCounts(counts);
  }

  async function loadUserLikes(userId: string) {
    const { data, error } = await supabase
      .from('likes')
      .select('video_id')
      .eq('user_id', userId);

    if (error) {
      console.error('loadUserLikes error:', error.message);
      return;
    }
    setUserLikes(new Set((data || []).map((r: any) => r.video_id)));
  }

  async function toggleLike(videoId: string) {
    if (!session?.user) {
      setMessage(lang === 'ar' ? 'سجّل الدخول للإعجاب.' : 'Login to like.');
      return;
    }

    const alreadyLiked = userLikes.has(videoId);

    if (alreadyLiked) {
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('video_id', videoId)
        .eq('user_id', session.user.id);

      if (error) {
        console.error('unlike error:', error.message);
        return;
      }
      setUserLikes(prev => {
        const next = new Set(prev);
        next.delete(videoId);
        return next;
      });
      setLikeCounts(prev => ({
        ...prev,
        [videoId]: Math.max(0, (prev[videoId] || 1) - 1)
      }));
    } else {
      const { error } = await supabase
        .from('likes')
        .insert({ video_id: videoId, user_id: session.user.id });

      if (error) {
        console.error('like error:', error.message);
        setMessage(error.message);
        return;
      }
      setUserLikes(prev => new Set(prev).add(videoId));
      setLikeCounts(prev => ({
        ...prev,
        [videoId]: (prev[videoId] || 0) + 1
      }));
    }
  }

  async function loginWithEmail(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      if (authMode === 'signup') {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setMessage(lang === 'ar' ? 'تم إنشاء الحساب. تحقق من بريدك.' : 'Account created. Check your email.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Auth failed');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
  }

  async function loginWithPi() {
  setBusy(true); setMessage('');
  try {
    // @ts-ignore
    if (!window.Pi) throw new Error('Pi SDK not loaded');
    // @ts-ignore
    const auth = await window.Pi.authenticate(['username'], (incomplete: any) => console.log('incomplete', incomplete));

    // استدعاء Edge Function للتحقق من Pi Token
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/pi-auth`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({ accessToken: auth.accessToken })
      }
    );

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Auth failed');
    }

    const { session, user } = await res.json();

    // تعيين الجلسة في Supabase
    await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token
    });

    setPiUsername(user.pi_username);
    localStorage.setItem('piUsername', user.pi_username);
    setMessage(lang === 'ar' ? `مرحباً @${user.pi_username}` : `Welcome @${user.pi_username}`);
  } catch (error) {
    setMessage(error instanceof Error ? error.message : 'Pi login failed');
  } finally { setBusy(false); }
}

  async function uploadVideo(event: FormEvent) {
    event.preventDefault();
    if (!session?.user) {
      setMessage(lang === 'ar' ? 'سجل الدخول أولاً لرفع الفيديو.' : 'Please login first.');
      return;
    }
    if (!channel) {
      setMessage(lang === 'ar' ? 'تأكد من تشغيل دالة إنشاء القناة التلقائية.' : 'Channel not found.');
      return;
    }
    if (!selectedFile) {
      setMessage(lang === 'ar' ? 'اختر ملف فيديو أولاً.' : 'Choose a video file first.');
      return;
    }
    if (!selectedFile.type.startsWith('video/')) {
      setMessage(lang === 'ar' ? 'الملف المختار ليس ملف فيديو.' : 'Selected file is not a video.');
      return;
    }
    if (selectedFile.size > 500 * 1024 * 1024) {
      setMessage(lang === 'ar' ? 'حجم الفيديو يتجاوز الحد المسموح (500MB).' : 'File too large (500MB max).');
      return;
    }

    setBusy(true);
    setMessage(lang === 'ar' ? 'جاري رفع الفيديو...' : 'Uploading video...');
    const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${session.user.id}/videos/${crypto.randomUUID()}-${safeName}`;

    try {
      const { error: storageError } = await supabase.storage
        .from('channel-media')
        .upload(path, selectedFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: selectedFile.type
        });
      if (storageError) throw storageError;

      const { data: publicData } = supabase.storage.from('channel-media').getPublicUrl(path);

      const { error: insertError } = await supabase.from('videos').insert({
        channel_id: channel.id,
        title: title.trim(),
        description: description.trim(),
        video_url: publicData.publicUrl,
        storage_path: path,
        is_short: isShort
      });

      if (insertError) {
        await supabase.storage.from('channel-media').remove([path]);
        throw insertError;
      }

      setTitle('');
      setDescription('');
      setSelectedFile(null);
      setBusy(false);
      setMessage(lang === 'ar' ? 'تم نشر الفيديو بنجاح في PiTube.' : 'Video published successfully.');
      await loadVideos();
      setPage('home');
    } catch (error: any) {
      setMessage('Error: ' + (error?.message || JSON.stringify(error)));
    } finally {
      setBusy(false);
    }
  }

  async function deleteVideo(video: Video) {
    if (!session?.user || !window.confirm(t.confirmDelete)) return;
    setBusy(true);
    try {
      const { error: rowError } = await supabase.from('videos').delete().eq('id', video.id);
      if (rowError) throw rowError;
      if (video.storage_path) {
        await supabase.storage.from('channel-media').remove([video.storage_path]);
      }
      setMessage(t.deleted);
      await loadVideos();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  const visibleVideos = useMemo(() => {
    return videos.filter((video) => {
      const matchesSearch = `${video.title} ${video.description || ''}`
        .toLowerCase()
        .includes(search.toLowerCase());
      const matchesCategory =
        activeCategory === categoriesMap[lang][0] ||
        (video.description || '').includes(activeCategory);
      return matchesSearch && matchesCategory;
    });
  }, [videos, search, activeCategory, lang]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="outline-btn" onClick={toggleLang} title="Change language">
          {t.langSwitch}
        </button>

        <button className="brand" onClick={() => setPage('home')}>
          <span className="brand-mark">▶</span>
          <span>PiTube</span>
        </button>

        <div className="search-box">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchPlaceholder}
          />
          <span>⌕</span>
        </div>

        <div className="top-actions">
          {session ? (
            <span className="user-chip">{session.user.email}</span>
          ) : (
            <button className="outline-btn" onClick={() => setPage('profile')} disabled={busy}>
              {t.loginPi}
            </button>
          )}
        </div>
      </header>

      <main>
        {message && (
          <div className="notice">
            <span>{message}</span>
            <button onClick={() => setMessage('')}>✕</button>
          </div>
        )}

        {page === 'home' && (
          <>
            <section className="welcome">
              <div>
                <p className="eyebrow">{t.heroEyebrow}</p>
                <h1>{t.heroTitle}</h1>
                <p>{t.heroDesc}</p>
                <button className="primary-btn" onClick={() => setPage('create')}>
                  {t.uploadBtn}
                </button>
              </div>
              <div className="welcome-icon">
                Pi<span>▶</span>
              </div>
            </section>

            <div className="section-heading">
              <div>
                <h2>{t.discoverTitle}</h2>
                <p>{t.discoverDesc}</p>
              </div>
              <span className="video-count">
                {visibleVideos.length} {lang === 'ar' ? 'فيديو' : 'videos'}
              </span>
            </div>

            <nav className="categories">
              {categoriesMap[lang].map((cat) => (
                <button
                  key={cat}
                  className={activeCategory === cat ? 'active' : ''}
                  onClick={() => setActiveCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </nav>

            {visibleVideos.length === 0 ? (
              <div className="empty-state">
                <div>▶</div>
                <h3>{t.noVideos}</h3>
              </div>
            ) : (
              <div className="video-grid">
                {visibleVideos.map((video) => {
                  const isLiked = userLikes.has(video.id);
                  const likesCount = likeCounts[video.id] || 0;

                  return (
                    <article className="video-card" key={video.id}>
                      <button className="thumb" onClick={() => setPlaying(video)}>
                        <video src={video.video_url} preload="metadata" muted />
                        <span className="play-badge">▶</span>
                        {video.is_short && <span className="short-badge">SHORT</span>}
                      </button>

                      <div className="video-info">
                        <div className="avatar">
                          {(video.channels?.name || 'P').slice(0, 1)}
                        </div>
                        <div className="video-copy">
                          <h3 onClick={() => setPlaying(video)}>{video.title}</h3>
                          <p>{video.channels?.name || 'PiTube'}</p>
                          <small>
                            {Number(video.views_count || 0).toLocaleString(lang === 'ar' ? 'ar' : 'en')}{' '}
                            {t.views} · {new Date(video.published_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}
                          </small>
                        </div>
                        <button
                          className={`like-btn ${isLiked ? 'liked' : ''}`}
                          onClick={() => toggleLike(video.id)}
                          title={isLiked ? t.liked : t.like}
                        >
                          {isLiked ? '❤️' : '🤍'} {likesCount}
                        </button>
                        {session?.user.id === channel?.owner_id && video.channel_id === channel?.id && (
                          <button
                            className="delete-btn"
                            onClick={() => deleteVideo(video)}
                            title={t.delete}
                          >
                            🗑
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {page === 'create' && (
          <section className="panel form-panel">
            <button className="back-btn" onClick={() => setPage('home')}>
              → {t.back}
            </button>
            <h1>{t.newVideo}</h1>
            <p className="muted">{t.uploadSuccess}</p>

            {!session && <div className="warning">{t.signInEmail}</div>}

            <form onSubmit={uploadVideo} className="upload-form">
              <label>
                {t.videoTitle}
                <input
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t.videoTitle}
                />
              </label>
              <label>
                {t.videoDesc}
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t.videoDesc}
                />
              </label>
              <label className="file-drop">
                {t.videoFile}
                <input
                  id="video-file"
                  type="file"
                  accept="video/*"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={isShort}
                  onChange={(e) => setIsShort(e.target.checked)}
                />
                {t.short}
              </label>
              <button
                className="primary-btn full-btn"
                disabled={busy || !session}
                type="submit"
              >
                {busy ? t.uploading : t.publish}
              </button>
            </form>
          </section>
        )}

        {page === 'profile' && (
          <section className="panel profile-panel">
            <h1>{t.myAccount}</h1>
            {session ? (
              <>
                <p>
                  {t.email}: <b>{session.user.email}</b>
                </p>
                <p>
                  {t.channel}: <b>{channel?.name || '...'}</b>
                </p>
                <p>
                  {t.handle}: <b>{channel?.handle || '...'}</b>
                </p>
                <button className="outline-btn" onClick={logout}>
                  {t.logoutEmail}
                </button>
              </>
            ) : (
              <form className="auth-form" onSubmit={loginWithEmail}>
                <input
                  type="email"
                  placeholder={t.email}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <input
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button className="primary-btn" type="submit" disabled={busy}>
                  {authMode === 'login' ? t.signIn : t.signUp}
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
                >
                  {authMode === 'login' ? t.signUp : t.signIn}
                </button>
              </form>
            )}

            <hr />
            <h3>{t.piAccount}</h3>
            {piUsername ? (
              <p>
                {t.welcomePi} @{piUsername}
                <button
                  className="outline-btn"
                  onClick={() => {
                    setPiUsername('');
                    localStorage.removeItem('piUsername');
                  }}
                >
                  {t.piLogout}
                </button>
              </p>
            ) : (
              <button className="outline-btn" onClick={loginWithPi} disabled={busy}>
                {t.loginPi}
              </button>
            )}
          </section>
        )}
      </main>

      <nav className="bottom-nav">
        <button
          className={page === 'home' ? 'selected' : ''}
          onClick={() => setPage('home')}
        >
          ⌂ {t.home}
        </button>
        <button
          className={page === 'create' ? 'selected' : ''}
          onClick={() => setPage('create')}
        >
          + {t.create}
        </button>
        <button
          className={page === 'profile' ? 'selected' : ''}
          onClick={() => setPage('profile')}
        >
          ◉ {t.profile}
        </button>
      </nav>

      {playing && (
        <div className="modal" onClick={() => setPlaying(null)}>
          <div className="player-box" onClick={(e) => e.stopPropagation()}>
            <button className="close-player" onClick={() => setPlaying(null)}>
              ✕
            </button>
            <video src={playing.video_url} controls autoPlay />
            <div className="player-likes" style={{ padding: '12px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                className={`like-btn ${userLikes.has(playing.id) ? 'liked' : ''}`}
                onClick={() => toggleLike(playing.id)}
              >
                {userLikes.has(playing.id) ? '❤️' : '🤍'} {likeCounts[playing.id] || 0} {t.likes}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
