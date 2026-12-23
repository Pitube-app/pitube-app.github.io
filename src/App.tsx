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
  const [page, setPage] = useState<'home' | 'create' | 'profile'>('home');
  const [lang, setLang] = useState<Lang>(() =>
    (localStorage.getItem('pitube-lang') as Lang) || 'ar'
  );
  const t = translations[lang];

  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [userLikes, setUserLikes] = useState<Set<string>>(new Set());

  // حالات صفحة القناة
  const [channelTab, setChannelTab] = useState<'all' | 'long' | 'shorts'>('all');
  const [editingChannel, setEditingChannel] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editBannerUrl, setEditBannerUrl] = useState('');
  const [channelStats, setChannelStats] = useState({
    videos: 0, views: 0, likes: 0, subscribers: 0
  });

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
      } catch (error) { console.error('Pi SDK init error', error); }
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      const meta = data.session?.user?.user_metadata;
      if (meta?.pi_username) setPiUsername(meta.pi_username);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      const meta = session?.user?.user_metadata;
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

  async function loadChannel(userId: string) {
    const { data } = await supabase.from('channels').select('*').eq('owner_id', userId).maybeSingle();
    if (data) {
      setChannel(data);
      setEditName(data.name);
      setEditDesc(data.description || '');
      setEditAvatarUrl(data.avatar_url || '');
      setEditBannerUrl(data.banner_url || '');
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
    (data || []).forEach((row: any) => {
      counts[row.video_id] = (counts[row.video_id] || 0) + 1;
    });
    setLikeCounts(counts);
  }

  async function loadUserLikes(userId: string) {
    const { data } = await supabase.from('likes').select('video_id').eq('user_id', userId);
    setUserLikes(new Set((data || []).map((r: any) => r.video_id)));
  }

  // إحصائيات القناة (تحديث تلقائي عند تغير القناة أو الفيديوهات)
  useEffect(() => {
    if (!channel) return;
    const channelVideos = videos.filter(v => v.channel_id === channel.id);
    const totalViews = channelVideos.reduce((sum, v) => sum + (v.views_count || 0), 0);
    const totalLikes = channelVideos.reduce((sum, v) => sum + (likeCounts[v.id] || 0), 0);
    (async () => {
      const { count } = await supabase
        .from('subscriptions')
        .select('*', { count: 'exact', head: true })
        .eq('channel_id', channel.id);
      setChannelStats({
        videos: channelVideos.length,
        views: totalViews,
        likes: totalLikes,
        subscribers: count || 0
      });
    })();
  }, [channel, videos, likeCounts]);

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

  async function saveChannel() {
    if (!channel) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('channels').update({
        name: editName.trim() || channel.name,
        description: editDesc.trim(),
        avatar_url: editAvatarUrl.trim(),
        banner_url: editBannerUrl.trim()
      }).eq('id', channel.id);
      if (error) throw error;
      setMessage(lang === 'ar' ? 'تم تحديث القناة ✅' : 'Channel updated ✅');
      setEditingChannel(false);
      await loadChannel(channel.owner_id);
    } catch (error: any) {
      setMessage('Error: ' + error.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
    setPiUsername('');
    setChannel(null);
  }

  async function loginWithPi() {
    setBusy(true); setMessage('');
    try {
      // @ts-ignore
      if (!window.Pi) throw new Error('Pi SDK not loaded');
      // @ts-ignore
      const auth = await window.Pi.authenticate(['username'], (incomplete: any) => console.log('incomplete', incomplete));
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
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Pi login failed');
    } finally { setBusy(false); }
  }

  async function uploadVideo(event: FormEvent) {
    event.preventDefault();
    if (!session?.user) return setMessage(lang === 'ar' ? 'سجل الدخول أولاً.' : 'Please login first.');
    if (!channel) return setMessage(lang === 'ar' ? 'لا توجد قناة.' : 'Channel not found.');
    if (!selectedFile) return setMessage(lang === 'ar' ? 'اختر ملف فيديو.' : 'Choose a video file first.');
    if (!selectedFile.type.startsWith('video/')) return setMessage('Not a video');
    if (selectedFile.size > 500 * 1024 * 1024) return setMessage('Max 500MB');

    setBusy(true); setMessage(lang === 'ar' ? 'جاري الرفع...' : 'Uploading...');
    const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${session.user.id}/videos/${crypto.randomUUID()}-${safeName}`;
    try {
      const { error: storageError } = await supabase.storage.from('channel-media').upload(path, selectedFile, { cacheControl: '3600', upsert: false, contentType: selectedFile.type });
      if (storageError) throw storageError;
      const { data: publicData } = supabase.storage.from('channel-media').getPublicUrl(path);
      const { error: insertError } = await supabase.from('videos').insert({
        channel_id: channel.id, title: title.trim(), description: description.trim(),
        video_url: publicData.publicUrl, storage_path: path, is_short: isShort
      });
      if (insertError) { await supabase.storage.from('channel-media').remove([path]); throw insertError; }
      setTitle(''); setDescription(''); setSelectedFile(null);
      setMessage(lang === 'ar' ? 'تم النشر!' : 'Published!');
      await loadVideos();
      setPage('home');
    } catch (error: any) {
      setMessage('Error: ' + (error?.message || JSON.stringify(error)));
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
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Delete failed'); }
    finally { setBusy(false); }
  }

  const visibleVideos = useMemo(() => {
    return videos.filter((video) => {
      const matchesSearch = `${video.title} ${video.description || ''}`.toLowerCase().includes(search.toLowerCase());
      const matchesCategory = activeCategory === categoriesMap[lang][0] || (video.description || '').includes(activeCategory);
      return matchesSearch && matchesCategory;
    });
  }, [videos, search, activeCategory, lang]);

  const channelVideos = useMemo(() => {
    if (!channel) return [];
    return videos.filter(v => v.channel_id === channel.id);
  }, [videos, channel]);

  const filteredChannelVideos = useMemo(() => {
    if (channelTab === 'long') return channelVideos.filter(v => !v.is_short);
    if (channelTab === 'shorts') return channelVideos.filter(v => v.is_short);
    return channelVideos;
  }, [channelVideos, channelTab]);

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
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.searchPlaceholder} />
          <span>⌕</span>
        </div>
        <div className="top-actions">
          {piUsername ? (
            <span className="user-chip">@{piUsername}</span>
          ) : (
            <button className="outline-btn" onClick={() => setPage('profile')} disabled={busy}>{t.loginPi}</button>
          )}
        </div>
      </header>

      <main>
        {message && <div className="notice"><span>{message}</span><button onClick={() => setMessage('')}>✕</button></div>}

        {page === 'home' && (
          <>
            <section className="welcome">
              <div>
                <p className="eyebrow">{t.heroEyebrow}</p>
                <h1>{t.heroTitle}</h1>
                <p>{t.heroDesc}</p>
                <button className="primary-btn" onClick={() => setPage('create')}>{t.uploadBtn}</button>
              </div>
              <div className="welcome-icon">Pi<span>▶</span></div>
            </section>
            <div className="section-heading">
              <div><h2>{t.discoverTitle}</h2><p>{t.discoverDesc}</p></div>
              <span className="video-count">{visibleVideos.length} {lang === 'ar' ? 'فيديو' : 'videos'}</span>
            </div>
            <nav className="categories">
              {categoriesMap[lang].map((cat) => (
                <button key={cat} className={activeCategory === cat ? 'active' : ''} onClick={() => setActiveCategory(cat)}>{cat}</button>
              ))}
            </nav>
            {visibleVideos.length === 0 ? (
              <div className="empty-state"><div>▶</div><h3>{t.noVideos}</h3></div>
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
                        <div className="avatar">{(video.channels?.name || 'P').slice(0, 1)}</div>
                        <div className="video-copy">
                          <h3 onClick={() => setPlaying(video)}>{video.title}</h3>
                          <p>{video.channels?.name || 'PiTube'}</p>
                          <small>{Number(video.views_count || 0).toLocaleString(lang === 'ar' ? 'ar' : 'en')} {t.views} · {new Date(video.published_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}</small>
                        </div>
                        <button className={`like-btn ${isLiked ? 'liked' : ''}`} onClick={() => toggleLike(video.id)} title={isLiked ? t.liked : t.like}>
                          {isLiked ? '❤️' : '🤍'} {likesCount}
                        </button>
                        {session?.user.id === channel?.owner_id && video.channel_id === channel?.id && (
                          <button className="delete-btn" onClick={() => deleteVideo(video)} title={t.delete}>🗑</button>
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
            <button className="back-btn" onClick={() => setPage('home')}>→ {t.back}</button>
            <h1>{t.newVideo}</h1>
            <p className="muted">{t.uploadSuccess}</p>
            {!session && <div className="warning">{t.signInEmail}</div>}
            <form onSubmit={uploadVideo} className="upload-form">
              <label>{t.videoTitle}<input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t.videoTitle} /></label>
              <label>{t.videoDesc}<textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t.videoDesc} /></label>
              <label className="file-drop">{t.videoFile}<input id="video-file" type="file" accept="video/*" onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} /></label>
              <label className="check-row"><input type="checkbox" checked={isShort} onChange={(e) => setIsShort(e.target.checked)} />{t.short}</label>
              <button className="primary-btn full-btn" disabled={busy || !session} type="submit">{busy ? t.uploading : t.publish}</button>
            </form>
          </section>
        )}

        {page === 'profile' && (
          <section className="channel-profile-page">
            {!session ? (
              <div className="panel profile-panel">
                <h1>{t.myAccount}</h1>
                <p>{t.signInEmail}</p>
              </div>
            ) : !channel ? (
              <div className="panel profile-panel"><h1>{t.myAccount}</h1><p>...</p></div>
            ) : (
              <>
                {/* Banner */}
                <div className="channel-banner" style={{
                  backgroundImage: channel.banner_url ? `url(${channel.banner_url})` : 'linear-gradient(135deg, #8B5CF6, #2D1B4E)',
                  backgroundSize: 'cover', backgroundPosition: 'center',
                  height: 180, borderRadius: '16px 16px 0 0', position: 'relative'
                }} />

                {/* Header + Avatar */}
                <div className="panel channel-header" style={{
                  borderRadius: '0 0 16px 16px',
                  marginTop: 0,
                  padding: '0 24px 24px',
                  position: 'relative'
                }}>
                  <div style={{
                    width: 110, height: 110, borderRadius: '50%',
                    background: '#1A1626',
                    border: '4px solid #1A1626',
                    marginTop: -55,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 42, fontWeight: 'bold', color: '#F5B841',
                    overflow: 'hidden'
                  }}>
                    {channel.avatar_url ? (
                      <img src={channel.avatar_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      channel.name.slice(0, 1).toUpperCase()
                    )}
                  </div>

                  {editingChannel ? (
                    <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <input className="input-field" placeholder={t.channelName} value={editName} onChange={e => setEditName(e.target.value)} />
                      <textarea className="input-field" rows={2} placeholder={t.channelDesc} value={editDesc} onChange={e => setEditDesc(e.target.value)} />
                      <input className="input-field" placeholder={t.avatarUrl} value={editAvatarUrl} onChange={e => setEditAvatarUrl(e.target.value)} />
                      <input className="input-field" placeholder={t.bannerUrl} value={editBannerUrl} onChange={e => setEditBannerUrl(e.target.value)} />
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button className="primary-btn" onClick={saveChannel} disabled={busy}>{t.save}</button>
                        <button className="outline-btn" onClick={() => setEditingChannel(false)}>{t.cancel}</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                        <div>
                          <h1 style={{ margin: 0 }}>{channel.name}</h1>
                          <p style={{ color: '#A09BB5', margin: '4px 0' }}>@{channel.handle}</p>
                          {channel.description && (
                            <p style={{ color: '#A09BB5', maxWidth: 500, marginTop: 8 }}>{channel.description}</p>
                          )}
                          <p style={{ color: '#A09BB5', fontSize: 13, marginTop: 8 }}>
                            {t.joinedOn} {new Date(channel.created_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}
                          </p>
                        </div>
                        <button className="primary-btn" onClick={() => setEditingChannel(true)}>{t.editChannel}</button>
                      </div>
                    </>
                  )}

                  {/* Stats */}
                  <div style={{ display: 'flex', gap: 24, marginTop: 20, flexWrap: 'wrap' }}>
                    <Stat number={channelStats.videos} label={t.statsVideos} />
                    <Stat number={channelStats.views} label={t.statsViews} />
                    <Stat number={channelStats.likes} label={t.statsLikes} />
                    <Stat number={channelStats.subscribers} label={t.subscribers} />
                  </div>
                </div>

                {/* Tabs */}
                <div style={{
                  display: 'flex', gap: 12, margin: '24px 0 16px', overflowX: 'auto'
                }}>
                  {([
                    ['all', t.allVideos],
                    ['long', t.longVideos],
                    ['shorts', t.shorts]
                  ] as const).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setChannelTab(k as any)}
                      className={channelTab === k ? 'primary-btn' : 'outline-btn'}
                      style={{ padding: '8px 18px', whiteSpace: 'nowrap' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Videos */}
                {filteredChannelVideos.length === 0 ? (
                  <div className="empty-state">
                    <div>▶</div>
                    <h3>
                      {channelTab === 'shorts' ? t.noShorts :
                       channelTab === 'long' ? t.noLongVideos : t.noVideos}
                    </h3>
                  </div>
                ) : (
                  <div className="video-grid">
                    {filteredChannelVideos.map((video) => {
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
                            <div className="video-copy">
                              <h3 onClick={() => setPlaying(video)}>{video.title}</h3>
                              <small>{Number(video.views_count || 0).toLocaleString(lang === 'ar' ? 'ar' : 'en')} {t.views} · {new Date(video.published_at).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}</small>
                            </div>
                            <button className={`like-btn ${isLiked ? 'liked' : ''}`} onClick={() => toggleLike(video.id)}>
                              {isLiked ? '❤️' : '🤍'} {likesCount}
                            </button>
                            <button className="delete-btn" onClick={() => deleteVideo(video)} title={t.delete}>🗑</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                <div style={{ marginTop: 32, padding: '16px 0', borderTop: '1px solid #2E2745' }}>
                  <button className="outline-btn" onClick={logout}>{t.logoutEmail}</button>
                </div>
              </>
            )}
          </section>
        )}
      </main>

      <nav className="bottom-nav">
        <button className={page === 'home' ? 'selected' : ''} onClick={() => setPage('home')}>⌂ {t.home}</button>
        <button className={page === 'create' ? 'selected' : ''} onClick={() => setPage('create')}>+ {t.create}</button>
        <button className={page === 'profile' ? 'selected' : ''} onClick={() => setPage('profile')}>◉ {t.profile}</button>
      </nav>

      {playing && (
        <div className="modal" onClick={() => setPlaying(null)}>
          <div className="player-box" onClick={(e) => e.stopPropagation()}>
            <button className="close-player" onClick={() => setPlaying(null)}>✕</button>
            <video src={playing.video_url} controls autoPlay />
            <div className="player-likes" style={{ padding: '12px', display: 'flex', alignItems: 'center', gap: 10 }}>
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

function Stat({ number, label }: { number: number; label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <span style={{ fontSize: 22, fontWeight: 'bold', color: '#F5B841' }}>
        {number.toLocaleString('en')}
      </span>
      <span style={{ fontSize: 12, color: '#A09BB5' }}>{label}</span>
    </div>
  );
}
