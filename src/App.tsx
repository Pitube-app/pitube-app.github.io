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
  const [piUsername, setPiUsername] = useState('');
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
  const [page, setPage] = useState<'home' | 'create' | 'profile' | 'shorts' | 'explore'>('home');
  const [lang, setLang] = useState<Lang>(() =>
    (localStorage.getItem('pitube-lang') as Lang) || 'ar'
  );
  const t = translations[lang];

  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [userLikes, setUserLikes] = useState<Set<string>>(new Set());

  const [channelTab, setChannelTab] = useState<'home' | 'videos' | 'shorts' | 'playlists' | 'about'>('home');
  const [editingChannel, setEditingChannel] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [bannerPreview, setBannerPreview] = useState('');
  const [channelStats, setChannelStats] = useState({ videos: 0, views: 0, likes: 0, subscribers: 0 });
  const [subscribed, setSubscribed] = useState(false);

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
      } catch (e) { console.error(e); }
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      const meta = data.session?.user?.user_metadata;
      if (meta?.pi_username) setPiUsername(meta.pi_username);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      const meta = s?.user?.user_metadata;
      if (meta?.pi_username) setPiUsername(meta.pi_username);
      else setPiUsername('');
    });

    loadVideos();
    return () => listener.subscription.unsubscribe();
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
    if (videos.length > 0) loadLikeCounts(videos.map(v => v.id));
  }, [videos]);

  useEffect(() => {
    if (!channel) return;
    const cVideos = videos.filter(v => v.channel_id === channel.id);
    const totalViews = cVideos.reduce((s, v) => s + (v.views_count || 0), 0);
    const totalLikes = cVideos.reduce((s, v) => s + (likeCounts[v.id] || 0), 0);
    (async () => {
      const { count } = await supabase
        .from('subscriptions')
        .select('*', { count: 'exact', head: true })
        .eq('channel_id', channel.id);
      setChannelStats({
        videos: cVideos.length,
        views: totalViews,
        likes: totalLikes,
        subscribers: count || 0
      });
      if (session?.user) {
        const { data: sub } = await supabase
          .from('subscriptions')
          .select('id')
          .eq('channel_id', channel.id)
          .eq('subscriber_id', session.user.id)
          .maybeSingle();
        setSubscribed(!!sub);
      }
    })();
  }, [channel, videos, likeCounts, session]);

  async function loadChannel(userId: string) {
    const { data } = await supabase.from('channels').select('*').eq('owner_id', userId).maybeSingle();
    if (data) {
      setChannel(data);
      setEditName(data.name);
      setEditDesc(data.description || '');
    }
  }

  async function loadVideos() {
    const { data } = await supabase
      .from('videos')
      .select('*, channels(name, handle, avatar_url)')
      .order('published_at', { ascending: false });
    setVideos(data || []);
  }

  async function loadLikeCounts(videoIds: string[]) {
    const { data } = await supabase.from('likes').select('video_id').in('video_id', videoIds);
    const counts: Record<string, number> = {};
    (data || []).forEach((row: any) => counts[row.video_id] = (counts[row.video_id] || 0) + 1);
    setLikeCounts(counts);
  }

  async function loadUserLikes(userId: string) {
    const { data } = await supabase.from('likes').select('video_id').eq('user_id', userId);
    setUserLikes(new Set((data || []).map((r: any) => r.video_id)));
  }

  async function toggleLike(videoId: string) {
    if (!session?.user) { setMessage(lang === 'ar' ? 'سجّل الدخول للإعجاب.' : 'Login to like.'); return; }
    if (userLikes.has(videoId)) {
      await supabase.from('likes').delete().eq('video_id', videoId).eq('user_id', session.user.id);
      setUserLikes(prev => { const n = new Set(prev); n.delete(videoId); return n; });
      setLikeCounts(prev => ({ ...prev, [videoId]: Math.max(0, (prev[videoId] || 1) - 1) }));
    } else {
      await supabase.from('likes').insert({ video_id: videoId, user_id: session.user.id });
      setUserLikes(prev => new Set(prev).add(videoId));
      setLikeCounts(prev => ({ ...prev, [videoId]: (prev[videoId] || 0) + 1 }));
    }
  }

  async function toggleSubscribe() {
    if (!session?.user || !channel) return;
    if (subscribed) {
      await supabase.from('subscriptions').delete().eq('channel_id', channel.id).eq('subscriber_id', session.user.id);
      setSubscribed(false);
      setChannelStats(prev => ({ ...prev, subscribers: Math.max(0, prev.subscribers - 1) }));
    } else {
      await supabase.from('subscriptions').insert({ channel_id: channel.id, subscriber_id: session.user.id });
      setSubscribed(true);
      setChannelStats(prev => ({ ...prev, subscribers: prev.subscribers + 1 }));
    }
  }

  async function uploadImage(file: File, folder: 'avatars' | 'banners'): Promise<string | null> {
    if (!session?.user) return null;
    if (!file.type.startsWith('image/')) {
      setMessage(lang === 'ar' ? 'الملف ليس صورة.' : 'Not an image.');
      return null;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage(lang === 'ar' ? 'الصورة كبيرة (حد 5MB).' : 'Image too large (5MB max).');
      return null;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${session.user.id}/${folder}/${crypto.randomUUID()}-${safeName}`;
    const { error } = await supabase.storage.from('channel-media').upload(path, file, {
      cacheControl: '3600', upsert: false, contentType: file.type
    });
    if (error) { setMessage('Upload error: ' + error.message); return null; }
    return supabase.storage.from('channel-media').getPublicUrl(path).data.publicUrl;
  }

  async function saveChannel() {
    if (!channel) return;
    setBusy(true);
    try {
      let avatarUrl = channel.avatar_url || '';
      let bannerUrl = channel.banner_url || '';
      if (avatarFile) { const u = await uploadImage(avatarFile, 'avatars'); if (u) avatarUrl = u; }
      if (bannerFile) { const u = await uploadImage(bannerFile, 'banners'); if (u) bannerUrl = u; }

      const { error } = await supabase.from('channels').update({
        name: editName.trim() || channel.name,
        description: editDesc.trim(),
        avatar_url: avatarUrl,
        banner_url: bannerUrl
      }).eq('id', channel.id);
      if (error) throw error;

      setMessage(lang === 'ar' ? 'تم تحديث القناة ✅' : 'Channel updated ✅');
      setEditingChannel(false);
      setAvatarFile(null); setBannerFile(null);
      setAvatarPreview(''); setBannerPreview('');
      await loadChannel(channel.owner_id);
    } catch (e: any) {
      setMessage('Error: ' + e.message);
    } finally { setBusy(false); }
  }

  async function logout() {
    await supabase.auth.signOut();
    setPiUsername(''); setChannel(null);
  }

  async function loginWithPi() {
    setBusy(true); setMessage('');
    try {
      // @ts-ignore
      if (!window.Pi) throw new Error('Pi SDK not loaded');
      // @ts-ignore
      const auth = await window.Pi.authenticate(['username'], (incomplete: any) => console.log(incomplete));
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/pi-auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ accessToken: auth.accessToken })
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Auth failed'); }
      const { session, user } = await res.json();
      await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
      setPiUsername(user.pi_username);
      setMessage(lang === 'ar' ? `مرحباً @${user.pi_username}` : `Welcome @${user.pi_username}`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Pi login failed');
    } finally { setBusy(false); }
  }

  async function uploadVideo(event: FormEvent) {
    event.preventDefault();
    if (!session?.user) return setMessage(lang === 'ar' ? 'سجل الدخول أولاً.' : 'Login first.');
    if (!channel) return setMessage(lang === 'ar' ? 'لا توجد قناة.' : 'No channel.');
    if (!selectedFile) return setMessage(lang === 'ar' ? 'اختر فيديو.' : 'Choose a video.');
    if (!selectedFile.type.startsWith('video/')) return setMessage('Not a video');
    if (selectedFile.size > 500 * 1024 * 1024) return setMessage('Max 500MB');

    setBusy(true); setMessage(lang === 'ar' ? 'جاري الرفع...' : 'Uploading...');
    const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${session.user.id}/videos/${crypto.randomUUID()}-${safeName}`;
    try {
      const { error: se } = await supabase.storage.from('channel-media').upload(path, selectedFile, {
        cacheControl: '3600', upsert: false, contentType: selectedFile.type
      });
      if (se) throw se;
      const { data: pd } = supabase.storage.from('channel-media').getPublicUrl(path);
      const { error: ie } = await supabase.from('videos').insert({
        channel_id: channel.id, title: title.trim(), description: description.trim(),
        video_url: pd.publicUrl, storage_path: path, is_short: isShort
      });
      if (ie) { await supabase.storage.from('channel-media').remove([path]); throw ie; }
      setTitle(''); setDescription(''); setSelectedFile(null);
      setMessage(lang === 'ar' ? 'تم النشر!' : 'Published!');
      await loadVideos();
      setPage('home');
    } catch (e: any) {
      setMessage('Error: ' + (e?.message || JSON.stringify(e)));
    } finally { setBusy(false); }
  }

  async function deleteVideo(video: Video) {
    if (!session?.user || !window.confirm(t.confirmDelete)) return;
    setBusy(true);
    try {
      await supabase.from('videos').delete().eq('id', video.id);
      if (video.storage_path) await supabase.storage.from('channel-media').remove([video.storage_path]);
      setMessage(t.deleted);
      await loadVideos();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Delete failed'); }
    finally { setBusy(false); }
  }

  const visibleVideos = useMemo(() => videos.filter(v => {
    const s = `${v.title} ${v.description || ''}`.toLowerCase().includes(search.toLowerCase());
    const c = activeCategory === categoriesMap[lang][0] || (v.description || '').includes(activeCategory);
    return s && c;
  }), [videos, search, activeCategory, lang]);

  const channelVideos = useMemo(() => channel ? videos.filter(v => v.channel_id === channel.id) : [], [videos, channel]);
  const filteredChannelVideos = useMemo(() => {
    if (channelTab === 'shorts') return channelVideos.filter(v => v.is_short);
    if (channelTab === 'videos') return channelVideos.filter(v => !v.is_short);
    return channelVideos;
  }, [channelVideos, channelTab]);

  return (
    <div className="app-shell">
      {/* Topbar */}
      <header className="topbar">
        <button className="brand" onClick={() => setPage('home')}>
          <span className="pi-mark">π</span>
          <span><b>Pi</b>Tube</span>
        </button>

        <div className="search">
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label="Search"
          />
          <button aria-label="Search">⌕</button>
        </div>

        <div className="top-actions">
          <button className="outline-btn" onClick={toggleLang} style={{ padding: '6px 12px', fontSize: 13 }}>
            {t.langSwitch}
          </button>
          {piUsername ? (
            <div className="avatar" title={`@${piUsername}`}>{piUsername[0].toUpperCase()}</div>
          ) : (
            <button className="outline-btn" onClick={() => setPage('profile')} disabled={busy}>
              {t.loginPi}
            </button>
          )}
        </div>
      </header>

      <div className="layout">
        {/* Sidebar */}
        <aside className="sidebar">
          <button className={`nav-item ${page === 'home' ? 'active' : ''}`} onClick={() => setPage('home')}>
            <span className="ico">⌂</span>{t.home}
          </button>
          <button className={`nav-item ${page === 'shorts' ? 'active' : ''}`} onClick={() => setPage('shorts')}>
            <span className="ico">ϟ</span>Shorts
          </button>
          <button className={`nav-item ${page === 'explore' ? 'active' : ''}`} onClick={() => setPage('explore')}>
            <span className="ico">◉</span>{lang === 'ar' ? 'استكشاف' : 'Explore'}
          </button>
          <button className={`nav-item ${page === 'create' ? 'active' : ''}`} onClick={() => setPage('create')}>
            <span className="ico">▣</span>{t.create}
          </button>
          <button className={`nav-item ${page === 'profile' ? 'active' : ''}`} onClick={() => setPage('profile')}>
            <span className="ico">♙</span>{t.profile}
          </button>
        </aside>

        {/* Main */}
        <main>
          {message && <div className="notice"><span>{message}</span><button onClick={() => setMessage('')}>✕</button></div>}

          {/* HOME */}
          {page === 'home' && (
            <>
              <section className="banner">
                <div className="banner-content">
                  <div className="banner-logo">
                    <span className="pi-mark">π</span>
                    <span>PiTube</span>
                  </div>
                  <div className="tagline">
                    {lang === 'ar' ? 'شاهد • اكتشف • استمتع' : 'Watch • Discover • Enjoy'}
                  </div>
                  <div className="banner-note">
                    {lang === 'ar' ? 'منصة الفيديوهات داخل عالم Pi Network' : 'Video platform inside Pi Network'}
                  </div>
                </div>
              </section>

              <div className="section-head">
                <h2>▶ {t.discoverTitle}</h2>
                <span>{t.discoverDesc}</span>
              </div>

              <nav className="categories">
                {categoriesMap[lang].map(cat => (
                  <button key={cat} className={activeCategory === cat ? 'active' : ''} onClick={() => setActiveCategory(cat)}>
                    {cat}
                  </button>
                ))}
              </nav>

              {visibleVideos.length === 0 ? (
                <div className="empty-state"><div>▶</div><h3>{t.noVideos}</h3></div>
              ) : (
                <div className="videos">
                  {visibleVideos.map(video => {
                    const isLiked = userLikes.has(video.id);
                    const likesCount = likeCounts[video.id] || 0;
                    return (
                      <article className="video-card" key={video.id}>
                        <button className="thumb" onClick={() => setPlaying(video)}>
                          <video src={video.video_url} preload="metadata" muted />
                          <span className="play-badge">▶</span>
                          {video.is_short && <span className="short-badge">SHORT</span>}
                        </button>
                        <div className="video-title">{video.title}</div>
                        <div className="video-meta">
                          {Number(video.views_count || 0).toLocaleString(lang === 'ar' ? 'ar' : 'en')} {t.views} ·{' '}
                          {new Date(video.published_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}
                        </div>
                        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                          <button className={`like-btn ${isLiked ? 'liked' : ''}`} onClick={() => toggleLike(video.id)}>
                            {isLiked ? '❤️' : '🤍'} {likesCount}
                          </button>
                          {session?.user.id === channel?.owner_id && video.channel_id === channel?.id && (
                            <button className="delete-btn" onClick={() => deleteVideo(video)}>🗑</button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* SHORTS */}
          {page === 'shorts' && (
            <>
              <div className="section-head">
                <h2>⚡ Shorts</h2>
                <span>{lang === 'ar' ? 'فيديوهات قصيرة' : 'Short videos'}</span>
              </div>
              {videos.filter(v => v.is_short).length === 0 ? (
                <div className="empty-state"><div>⚡</div><h3>{lang === 'ar' ? 'لا توجد Shorts بعد' : 'No shorts yet'}</h3></div>
              ) : (
                <div className="shorts-grid">
                  {videos.filter(v => v.is_short).map(v => (
                    <button className="short-card" key={v.id} onClick={() => setPlaying(v)}>
                      <video src={v.video_url} preload="metadata" muted />
                      <span className="play-badge">▶</span>
                      <h4>{v.title}</h4>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* EXPLORE */}
          {page === 'explore' && (
            <>
              <div className="section-head">
                <h2>{lang === 'ar' ? 'استكشاف' : 'Explore'}</h2>
                <span>{lang === 'ar' ? 'اكتشف محتوى جديد' : 'Discover new content'}</span>
              </div>
              {visibleVideos.length === 0 ? (
                <div className="empty-state"><div>◉</div><h3>{t.noVideos}</h3></div>
              ) : (
                <div className="videos">
                  {visibleVideos.map(video => (
                    <article className="video-card" key={video.id}>
                      <button className="thumb" onClick={() => setPlaying(video)}>
                        <video src={video.video_url} preload="metadata" muted />
                        <span className="play-badge">▶</span>
                      </button>
                      <div className="video-title">{video.title}</div>
                      <div className="video-meta">{video.channels?.name || 'PiTube'}</div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {/* CREATE */}
          {page === 'create' && (
            <section className="panel form-panel">
              <button className="back-btn" onClick={() => setPage('home')}>→ {t.back}</button>
              <h1>{t.newVideo}</h1>
              <p className="muted">{t.uploadSuccess}</p>
              {!session && <div className="warning">{t.signInEmail}</div>}
              <form onSubmit={uploadVideo} className="upload-form">
                <label>{t.videoTitle}<input className="input-field" required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} placeholder={t.videoTitle} /></label>
                <label>{t.videoDesc}<textarea className="input-field" rows={4} value={description} onChange={e => setDescription(e.target.value)} placeholder={t.videoDesc} /></label>
                <label className="file-drop">{t.videoFile}<input className="input-field" id="video-file" type="file" accept="video/*" onChange={e => setSelectedFile(e.target.files?.[0] || null)} /></label>
                <label className="check-row"><input type="checkbox" checked={isShort} onChange={e => setIsShort(e.target.checked)} />{t.short}</label>
                <button className="primary-btn full-btn" disabled={busy || !session} type="submit">{busy ? t.uploading : t.publish}</button>
              </form>
            </section>
          )}

          {/* PROFILE / CHANNEL */}
          {page === 'profile' && (
            <section>
              {!session ? (
                <div className="panel profile-panel">
                  <h1>{t.myAccount}</h1>
                  <p>{t.signInEmail}</p>
                  <button className="primary-btn" onClick={loginWithPi} disabled={busy}>{t.loginPi}</button>
                </div>
              ) : !channel ? (
                <div className="panel profile-panel"><h1>...</h1></div>
              ) : (
                <>
                  {/* Channel Banner */}
                  <div className="channel-banner" style={{
                    backgroundImage: channel.banner_url
                      ? `url(${channel.banner_url})`
                      : 'radial-gradient(circle at 18% 60%,#4d20b9 0,transparent 34%),radial-gradient(circle at 80% 10%,#8b22f4 0,transparent 35%),linear-gradient(110deg,#120b2c,#28105c 55%,#100a23)'
                  }}>
                    <div className="banner-content">
                      <div className="banner-logo">
                        <span className="pi-mark">π</span>
                        <span>PiTube</span>
                      </div>
                      <div className="tagline">{lang === 'ar' ? 'شاهد • اكتشف • استمتع' : 'Watch • Discover • Enjoy'}</div>
                    </div>
                  </div>

                  {/* Channel Header */}
                  <section className="channel">
                    <div className="channel-avatar">
                      {channel.avatar_url
                        ? <img src={channel.avatar_url} alt="" />
                        : channel.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="channel-info">
                      <h1>{channel.name}</h1>
                      <div className="handle">@{channel.handle}</div>
                      <div className="stats">
                        {channelStats.subscribers.toLocaleString(lang === 'ar' ? 'ar' : 'en')} {t.subscribers} ·{' '}
                        {channelStats.videos} {t.statsVideos}
                      </div>
                      {channel.description && <p className="description">{channel.description}</p>}

                      {!editingChannel && (
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                          <button className="subscribe" onClick={toggleSubscribe}>
                            {subscribed ? `✓ ${t.subscribed}` : `＋ ${t.subscribe}`}
                          </button>
                          <button className="outline-btn" onClick={() => setEditingChannel(true)}>
                            ✏️ {t.editChannel}
                          </button>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Edit form */}
                  {editingChannel && (
                    <div className="panel" style={{ marginBottom: 16 }}>
                      <div className="channel-edit-form">
                        <input className="input-field" placeholder={t.channelName} value={editName} onChange={e => setEditName(e.target.value)} />
                        <textarea className="input-field" rows={2} placeholder={t.channelDesc} value={editDesc} onChange={e => setEditDesc(e.target.value)} />

                        <label className="upload-image-label">
                          🖼️ {t.avatarUrl}
                          <input type="file" accept="image/*" onChange={e => {
                            const f = e.target.files?.[0] || null;
                            setAvatarFile(f);
                            if (f) setAvatarPreview(URL.createObjectURL(f));
                          }} />
                        </label>
                        {avatarPreview && <img src={avatarPreview} className="preview-circle" alt="" />}

                        <label className="upload-image-label">
                          🎨 {t.bannerUrl}
                          <input type="file" accept="image/*" onChange={e => {
                            const f = e.target.files?.[0] || null;
                            setBannerFile(f);
                            if (f) setBannerPreview(URL.createObjectURL(f));
                          }} />
                        </label>
                        {bannerPreview && <img src={bannerPreview} className="preview-banner" alt="" />}

                        <div className="edit-actions">
                          <button className="primary-btn" onClick={saveChannel} disabled={busy}>{t.save}</button>
                          <button className="outline-btn" onClick={() => setEditingChannel(false)}>{t.cancel}</button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tabs */}
                  <nav className="tabs" aria-label="Channel sections">
                    {[
                      ['home', lang === 'ar' ? 'الرئيسية' : 'Home'],
                      ['videos', lang === 'ar' ? 'الفيديوهات' : 'Videos'],
                      ['shorts', 'Shorts'],
                      ['playlists', lang === 'ar' ? 'قوائم التشغيل' : 'Playlists'],
                      ['about', lang === 'ar' ? 'حول' : 'About']
                    ].map(([k, label]) => (
                      <button
                        key={k}
                        className={`tab ${channelTab === k ? 'active' : ''}`}
                        onClick={() => setChannelTab(k as any)}
                      >
                        {label}
                      </button>
                    ))}
                  </nav>

                  {/* Tab content */}
                  {channelTab === 'about' && (
                    <div className="panel" style={{ marginTop: 16 }}>
                      <h2>{lang === 'ar' ? 'حول القناة' : 'About'}</h2>
                      <p style={{ color: '#A09BB5', margin: '12px 0' }}>
                        {channel.description || (lang === 'ar' ? 'لا يوجد وصف' : 'No description')}
                      </p>
                      <hr style={{ border: 'none', borderTop: '1px solid #2E2745', margin: '12px 0' }} />
                      <p style={{ color: '#A09BB5' }}>📅 {t.joinedOn}: {new Date(channel.created_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}</p>
                      <p style={{ color: '#A09BB5' }}>👤 @{channel.handle}</p>
                    </div>
                  )}

                  {channelTab === 'playlists' && (
                    <div className="empty-state">
                      <div>📚</div>
                      <h3>{lang === 'ar' ? 'قوائم التشغيل قريباً' : 'Playlists coming soon'}</h3>
                    </div>
                  )}

                  {(channelTab === 'home' || channelTab === 'videos' || channelTab === 'shorts') && (
                    <>
                      {filteredChannelVideos.length === 0 ? (
                        <div className="empty-state">
                          <div>{channelTab === 'shorts' ? '⚡' : '🎬'}</div>
                          <h3>
                            {channelTab === 'shorts' ? t.noShorts :
                              channelTab === 'videos' ? t.noLongVideos : t.noVideos}
                          </h3>
                        </div>
                      ) : (
                        <div className="videos">
                          {filteredChannelVideos.map(video => {
                            const isLiked = userLikes.has(video.id);
                            const likesCount = likeCounts[video.id] || 0;
                            return (
                              <article className="video-card" key={video.id}>
                                <button className="thumb" onClick={() => setPlaying(video)}>
                                  <video src={video.video_url} preload="metadata" muted />
                                  <span className="play-badge">▶</span>
                                  {video.is_short && <span className="short-badge">SHORT</span>}
                                </button>
                                <div className="video-title">{video.title}</div>
                                <div className="video-meta">
                                  {Number(video.views_count || 0).toLocaleString()} {t.views} ·{' '}
                                  {new Date(video.published_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}
                                </div>
                                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                                  <button className={`like-btn ${isLiked ? 'liked' : ''}`} onClick={() => toggleLike(video.id)}>
                                    {isLiked ? '❤️' : '🤍'} {likesCount}
                                  </button>
                                  <button className="delete-btn" onClick={() => deleteVideo(video)}>🗑</button>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  <div style={{ marginTop: 32, padding: '16px 0', borderTop: '1px solid #2E2745' }}>
                    <button className="outline-btn" onClick={logout}>{t.logoutEmail}</button>
                  </div>
                </>
              )}
            </section>
          )}
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="mobile-nav">
        <button className={page === 'home' ? 'selected' : ''} onClick={() => setPage('home')}>
          <span>⌂</span>{t.home}
        </button>
        <button className={page === 'shorts' ? 'selected' : ''} onClick={() => setPage('shorts')}>
          <span>ϟ</span>Shorts
        </button>
        <button className={page === 'explore' ? 'selected' : ''} onClick={() => setPage('explore')}>
          <span>⌕</span>{lang === 'ar' ? 'استكشاف' : 'Explore'}
        </button>
        <button className={page === 'create' ? 'selected' : ''} onClick={() => setPage('create')}>
          <span>＋</span>{t.create}
        </button>
        <button className={page === 'profile' ? 'selected' : ''} onClick={() => setPage('profile')}>
          <span>♙</span>{t.profile}
        </button>
      </nav>

      {/* Video modal */}
      {playing && (
        <div className="modal" onClick={() => setPlaying(null)}>
          <div className="player-box" onClick={e => e.stopPropagation()}>
            <button className="close-player" onClick={() => setPlaying(null)}>✕</button>
            <video src={playing.video_url} controls autoPlay />
            <div className="player-likes">
              <button className={`like-btn ${userLikes.has(playing.id) ? 'liked' : ''}`} onClick={() => toggleLike(playing.id)}>
                {userLikes.has(playing.id) ? '❤️' : '🤍'} {likeCounts[playing.id] || 0} {t.likes}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
