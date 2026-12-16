window.startGatherSupabaseApp = function startGatherSupabaseApp(config) {
  const profileViewKey = "gather-profile-view-id";
  const postRetentionMs = 30 * 24 * 60 * 60 * 1000;
  const client = window.supabase.createClient(config.url, config.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  let authUser = null;
  let profile = null;
  let privateProfile = null;
  let posts = [];
  let stories = [];
  let communities = [];
  let communityMemberIds = new Set();
  let communityRoleCandidates = [];
  let activeFilter = "all";
  let viewedProfileUserId = window.sessionStorage.getItem(profileViewKey);
  let activeView = viewedProfileUserId ? "profile" : "feed";
  let viewedProfile = null;
  let profilePosts = [];
  let messages = [];
  let messageContacts = new Map();
  let messageRecipientResults = [];
  let activeMessageUserId = null;
  let messageSearchOpen = false;
  let messageSearchRevision = 0;
  let storyViewerUserId = null;
  let storyViewerIndex = 0;
  let communityFilter = "all";
  let activeCommunityId = null;
  let activeCommunityRolesOpen = false;
  let editingCommunityId = null;
  let pendingCommunityKind = "page";
  let searchTerm = "";
  let searchMembers = [];
  let searchMembersRevision = 0;
  let searchMembersTerm = "";
  const viewHistory = [];
  let navigatingHistory = false;
  let friends = [];
  let friendQuery = "";
  let friendSearchResults = [];
  let friendSearchRevision = 0;
  let marketplaceListings = [];
  let marketplaceQuery = "";
  let marketplaceCategory = "all";
  let marketplaceLoaded = false;
  let pendingListingImageData = [];
  let datingProfile = null;
  let datingCandidates = [];
  let datingRegion = "";
  let datingLoaded = false;
  let datingMatchesOnly = false;
  let notifications = [];
  let notificationsLoaded = false;
  let notificationMarkTimer;
  let pendingPostMedia = [];
  const pendingEditVideoFiles = new WeakMap();
  let pendingProfileImageData = "";
  let pendingCoverImageData = "";
  let removeProfileImage = false;
  let removeCoverPhoto = false;
  let pendingSharedPostId = new URLSearchParams(window.location.hash.slice(1)).get("post");
  let realtimeChannel = null;
  let sessionSyncRevision = 0;
  let toastTimer;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function displayName() {
    return profile?.display_name || authUser?.user_metadata?.display_name ||
      authUser?.email?.split("@")[0] || "Gather member";
  }

  async function loadProfileData(userId) {
    const { data, error } = await client.rpc("get_gather_profile", { p_user_id: userId }).maybeSingle();
    if (error) throw error;
    return data;
  }

  function initials(name) {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
  }

  function avatar(personName, userId, imageUrl = "", extraClass = "") {
    const currentClass = authUser && userId === authUser.id ? "current-avatar" : "";
    const safeImage = safeImageUrl(imageUrl);
    const content = safeImage
      ? `<img src="${escapeHtml(safeImage)}" alt="">`
      : escapeHtml(initials(personName));
    return `<span class="avatar avatar-user ${currentClass} ${extraClass}" aria-hidden="true">${content}</span>`;
  }

  function showToast(message) {
    const toast = document.querySelector("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function showError(prefix, error) {
    console.error(prefix, error);
    showToast(`${prefix} ${error?.message || "Please try again."}`);
  }

  function updateIdentity() {
    const name = displayName();
    const avatarText = initials(name);
    document.querySelector("#account-name").textContent = name;
    document.querySelector("#sidebar-name").textContent = name;
    document.querySelector("#composer-prompt").textContent = `What's happening in ${name.split(/\s+/)[0]}'s world?`;
    document.querySelectorAll(".current-avatar").forEach((element) => {
      const imageUrl = safeImageUrl(profile?.avatar_url);
      element.innerHTML = imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="">` : escapeHtml(avatarText);
      element.className = "avatar avatar-user current-avatar";
    });
  }

  function relativeTime(value) {
    const date = new Date(value);
    const seconds = Math.round((date.getTime() - Date.now()) / 1000);
    const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    if (Math.abs(seconds) < 60) return formatter.format(seconds, "second");
    if (Math.abs(seconds) < 3600) return formatter.format(Math.round(seconds / 60), "minute");
    if (Math.abs(seconds) < 86400) return formatter.format(Math.round(seconds / 3600), "hour");
    if (Math.abs(seconds) < 604800) return formatter.format(Math.round(seconds / 86400), "day");
    return date.toLocaleDateString();
  }

  function safeImageUrl(value) {
    if (!value) return "";
    try {
      const url = new URL(value, config.url);
      return url.protocol === "https:" ? url.href : "";
    } catch (error) {
      return "";
    }
  }

  function isActivePost(post) {
    return !post.deleted_at && !post.archived_at;
  }

  function daysUntilPostPurge(post) {
    const markedAt = post.deleted_at || post.archived_at;
    const timestamp = markedAt ? Date.parse(markedAt) : NaN;
    return Number.isFinite(timestamp)
      ? Math.max(0, Math.ceil((timestamp + postRetentionMs - Date.now()) / (24 * 60 * 60 * 1000)))
      : 30;
  }

  const commentReactionEmojis = ["👍", "❤️", "😂", "😮", "😢", "🎉", "🔥", "👏"];

  function commentReactionSummary(comment) {
    const counts = new Map();
    (comment.reactions || []).forEach((reaction) => {
      const entry = counts.get(reaction.emoji) || { emoji: reaction.emoji, count: 0, mine: false };
      entry.count += 1;
      if (authUser && reaction.user_id === authUser.id) entry.mine = true;
      counts.set(reaction.emoji, entry);
    });
    return [...counts.values()];
  }

  function renderComment(comment, nested = false) {
    const name = comment.profiles?.display_name || "Gather member";
    const isOwner = authUser && comment.author_id === authUser.id;
    const replyButton = nested ? "" : `<button type="button" class="text-button" data-action="reply-comment">Reply</button>`;
    const ownerButtons = isOwner ? `<button type="button" class="text-button" data-action="edit-comment">Edit</button><button type="button" class="text-button" data-action="delete-comment">Delete</button>` : "";
    const replies = nested ? "" : (comment.replies || []).map((reply) => renderComment(reply, true)).join("");
    const summary = commentReactionSummary(comment);
    const chips = summary.map((entry) => `<button type="button" class="comment-reaction-chip ${entry.mine ? "mine" : ""}" data-action="toggle-reaction" data-emoji="${escapeHtml(entry.emoji)}" aria-label="React with ${escapeHtml(entry.emoji)}" aria-pressed="${entry.mine}">${escapeHtml(entry.emoji)}<span>${entry.count}</span></button>`).join("");
    const picker = authUser
      ? `<button type="button" class="text-button comment-react-toggle" data-action="open-reaction-picker" aria-label="React to ${escapeHtml(name)}'s comment" aria-expanded="false">☺ React</button>
        <div class="comment-reaction-picker" hidden>${commentReactionEmojis.map((emoji) => `<button type="button" data-action="toggle-reaction" data-emoji="${escapeHtml(emoji)}" aria-label="React with ${escapeHtml(emoji)}">${emoji}</button>`).join("")}</div>`
      : "";
    return `<div class="comment-item ${nested ? "comment-reply" : ""}" data-comment-id="${escapeHtml(comment.id)}">
      ${avatar(name, comment.author_id, comment.profiles?.avatar_url)}<div class="comment-bubble"><strong><button class="profile-link" type="button" data-user-profile-id="${escapeHtml(comment.author_id)}">${escapeHtml(name)}</button></strong>${escapeHtml(comment.content)}</div>
      ${replyButton || ownerButtons || picker ? `<div class="comment-controls">${replyButton}${ownerButtons}${picker}</div>` : ""}
      ${summary.length ? `<div class="comment-reactions" aria-label="Reactions">${chips}</div>` : ""}
      <form class="comment-edit-form" hidden><textarea name="edit-comment" maxlength="240" aria-label="Edit your comment">${escapeHtml(comment.content)}</textarea><div class="edit-actions"><button type="button" class="text-button" data-action="cancel-comment-edit">Cancel</button><button type="submit" class="primary-button">Save</button></div></form>
      ${nested ? "" : `<form class="comment-reply-form" hidden><textarea name="reply" maxlength="240" aria-label="Reply to ${escapeHtml(name)}" placeholder="Write a reply..."></textarea><div class="edit-actions"><button type="button" class="text-button" data-action="cancel-comment-reply">Cancel</button><button type="submit" class="primary-button">Reply</button></div></form>`}
      ${replies ? `<div class="comment-replies">${replies}</div>` : ""}
    </div>`;
  }

  function postOwnerControls(post, context, isOwner) {
    if (!isOwner) return !post.repost_of ? `<button class="post-menu" aria-label="More post options" data-action="menu">···</button>` : "";
    if (context === "bin") {
      return `<div class="settings-post-actions"><button type="button" data-action="restore-post">Restore</button><button class="danger-text-button" type="button" data-action="permanent-delete">Delete permanently</button></div>`;
    }
    if (context === "archive") {
      return `<div class="settings-post-actions"><button type="button" data-action="restore-post">Return to feed</button><button class="danger-text-button" type="button" data-action="move-to-bin">Move to bin</button></div>`;
    }
    const repostControl = post.repost_of
      ? `<button type="button" data-action="undo-repost">Undo repost</button>`
      : `<button type="button" data-action="edit">Edit</button>`;
    return `<div class="owner-controls">${repostControl}<button type="button" data-action="archive-post">Archive</button><button type="button" data-action="move-to-bin">Move to bin</button></div>`;
  }

  function renderPostMedia(post, authorName) {
    const rawUrls = Array.isArray(post.image_urls) && post.image_urls.length
      ? post.image_urls
      : post.image_url ? [post.image_url] : [];
    const urls = rawUrls.map((url) => safeImageUrl(url)).filter(Boolean);
    if (!urls.length) return "";
    const items = urls.map((url) => {
      const isVideo = /\.(mp4|webm)(\?|$)/i.test(url) || (post.media_type === "video" && urls.length === 1);
      return isVideo
        ? `<div class="post-media-item post-video"><video src="${escapeHtml(url)}" controls preload="metadata" playsinline aria-label="Video shared by ${escapeHtml(authorName)}"></video></div>`
        : `<div class="post-media-item uploaded-image"><img src="${escapeHtml(url)}" alt="Photo shared by ${escapeHtml(authorName)}" loading="lazy"></div>`;
    }).join("");
    return `<div class="post-media post-media-count-${Math.min(urls.length, 4)}" data-media-count="${urls.length}">${items}</div>`;
  }

  function renderPost(post, context = "feed") {
    const isOwner = authUser && post.author_id === authUser.id;
    const sourceAuthorName = post.original_author_name || post.author_name;
    const sourceAuthorId = post.original_author_id || post.author_id;
    const sourceAvatar = post.original_author_avatar_url || post.author_avatar_url;
    const sourceCreatedAt = post.original_created_at || post.created_at;
    const media = renderPostMedia(post, sourceAuthorName);
    const likes = post.likes.length;
    const commentMarkup = post.comments.map((comment) => renderComment(comment)).join("");
    const commentCount = post.comment_count ?? totalCommentCount(post.comments);
    const repostCount = post.repost_count || 0;
    const managed = context === "bin" || context === "archive";
    const daysRemaining = daysUntilPostPurge(post);
    const retentionNote = managed
      ? `<p class="post-retention-note">Permanently deleted in ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"}.</p>`
      : "";
    return `<article class="post-card card" data-post-id="${escapeHtml(post.id)}">
      ${post.repost_of ? `<div class="repost-banner">${avatar(post.author_name, post.author_id, post.author_avatar_url)}<strong>${escapeHtml(post.author_name)}</strong> reposted</div>` : ""}
      <header class="post-header">${avatar(sourceAuthorName, sourceAuthorId, sourceAvatar)}<div><button class="post-author profile-link" type="button" data-user-profile-id="${escapeHtml(sourceAuthorId)}">${escapeHtml(sourceAuthorName)}</button><div class="post-meta">${escapeHtml(relativeTime(sourceCreatedAt))} <span>·</span> ♧</div></div>
      ${postOwnerControls(post, context, isOwner)}</header>
      <p class="post-copy">${escapeHtml(post.content)}</p>${media}${retentionNote}
      <form class="post-edit-form" hidden>
        <textarea name="edit-text" maxlength="5000" aria-label="Edit your post">${escapeHtml(post.content)}</textarea>
        <div class="edit-image-preview"></div>
        <div class="edit-image-row">${(Array.isArray(post.image_urls) && post.image_urls.length) || post.image_url ? `<button type="button" class="text-button" data-action="remove-image">Remove media</button>` : ""}<label class="text-button">Change photo or video<input type="file" name="edit-image" accept="image/*,video/mp4,video/webm" class="visually-hidden"></label></div>
        <div class="edit-actions"><button type="button" class="text-button" data-action="cancel-edit">Cancel</button><button type="submit" class="primary-button">Save edit</button></div>
      </form>
      <div class="post-stats"><span class="reaction-summary">${likes ? `<span class="reaction-dot">♥</span>${likes} ${likes === 1 ? "little love" : "little loves"}` : "Be the first to react"}</span><span>${commentCount} comments&nbsp;&nbsp;·&nbsp;&nbsp;${repostCount} reposts</span></div>
      <div class="post-actions" ${managed ? "hidden" : ""}>
        <button class="post-action ${post.liked ? "liked" : ""}" data-action="like"><span class="action-icon">${post.liked ? "♥" : "♡"}</span>${post.liked ? "Liked" : "Like"}</button>
        <button class="post-action" data-action="focus-comment"><span class="action-icon">▱</span>Comment</button>
        <button class="post-action ${post.saved ? "liked" : ""}" data-action="save"><span class="action-icon">${post.saved ? "▣" : "♧"}</span>${post.saved ? "Saved" : "Save"}</button>
        <button class="post-action" data-action="share"><span class="action-icon">↗</span>Share</button>
        <button class="post-action ${post.reposted_by_me ? "liked" : ""}" data-action="repost"><span class="action-icon">↻</span>${post.reposted_by_me ? "Reposted" : "Repost"}</button>
      </div>
      <div class="comments" ${managed ? "hidden" : ""}><div class="comment-list">${commentMarkup}</div>
        <form class="comment-form">${avatar(displayName(), authUser?.id, profile?.avatar_url)}<input name="comment" maxlength="240" placeholder="Write a little comment..." aria-label="Write a comment"><button type="submit" aria-label="Send comment">↗</button></form>
      </div>
    </article>`;
  }

  function visiblePosts() {
    let result = posts.filter(isActivePost);
    if (activeView === "friends" || activeFilter === "following") {
      result = result.filter((post) => post.author_id !== authUser?.id);
    }
    if (activeView === "saved" || activeFilter === "saved") {
      result = result.filter((post) => post.saved);
    }
    if (searchTerm) {
      const query = searchTerm.toLowerCase();
      result = result.filter((post) =>
        `${post.author_name} ${post.original_author_name || ""} ${post.content} ${commentText(post.comments)}`.toLowerCase().includes(query));
    }
    return result;
  }

  function commentText(comments) {
    return comments.map((comment) => `${comment.content} ${commentText(comment.replies || [])}`).join(" ");
  }

  function totalCommentCount(comments) {
    return comments.reduce((total, comment) => total + 1 + totalCommentCount(comment.replies || []), 0);
  }

  function findCommentById(comments, commentId) {
    for (const comment of comments) {
      if (comment.id === commentId) return comment;
      const reply = findCommentById(comment.replies || [], commentId);
      if (reply) return reply;
    }
    return null;
  }

  function renderSettingsPage() {
    const signedIn = Boolean(authUser);
    document.querySelector("#settings-account-name").textContent = signedIn ? displayName() : "Not signed in";
    document.querySelector("#settings-account-email").textContent = signedIn ? authUser.email || "" : "Sign in to manage your account";
    document.querySelector("#settings-account-status").textContent = signedIn ? "Supabase account on this device" : "Sign in to manage your account";
    document.querySelector("#settings-password-fields").disabled = !signedIn;
    document.querySelector("#settings-security-note").textContent = signedIn
      ? "Confirm your current password before setting a new one."
      : "Sign in to change your password.";
    const browserAlerts = document.querySelector("#setting-browser-alerts");
    const alertNote = document.querySelector("#settings-browser-alert-note");
    browserAlerts.disabled = !signedIn || typeof window.Notification === "undefined";
    alertNote.textContent = !signedIn
      ? "Sign in to enable browser alerts."
      : typeof window.Notification === "undefined"
        ? "Browser alerts aren't supported by this browser."
        : window.Notification.permission === "denied"
          ? "Allow Gather notifications in your browser settings to enable alerts."
          : "Requires browser permission; alerts are for new posts from other members.";
    window.GatherSettings.syncControls();
    renderPostManagement();
  }

  function renderPostManagement() {
    const ownPosts = authUser ? posts.filter((post) => post.author_id === authUser.id) : [];
    const archived = ownPosts.filter((post) => post.archived_at && !post.deleted_at)
      .sort((a, b) => Date.parse(b.archived_at) - Date.parse(a.archived_at));
    const binned = ownPosts.filter((post) => post.deleted_at)
      .sort((a, b) => Date.parse(b.deleted_at) - Date.parse(a.deleted_at));
    document.querySelector("#settings-archive-count").textContent = `${archived.length} ${archived.length === 1 ? "post" : "posts"}`;
    document.querySelector("#settings-bin-count").textContent = `${binned.length} ${binned.length === 1 ? "post" : "posts"}`;
    document.querySelector("#settings-clear-bin").disabled = !binned.length;
    document.querySelector("#settings-archive-posts").innerHTML = archived.length
      ? archived.map((post) => renderPost(post, "archive")).join("")
      : `<div class="empty-state"><div class="empty-icon">▤</div><strong>Your archive is empty</strong>Posts you archive will be kept here for 30 days.</div>`;
    document.querySelector("#settings-bin-posts").innerHTML = binned.length
      ? binned.map((post) => renderPost(post, "bin")).join("")
      : `<div class="empty-state"><div class="empty-icon">♧</div><strong>Your bin is empty</strong>Deleted posts stay here for 30 days before they are permanently removed.</div>`;
  }

  function activeStoriesFor(userId) {
    return stories.filter((story) => story.user_id === userId && Date.parse(story.expires_at) > Date.now())
      .sort((first, second) => Date.parse(first.created_at) - Date.parse(second.created_at));
  }

  function renderStories() {
    const strip = document.querySelector("#story-strip");
    const currentAvatar = avatar(displayName(), authUser?.id, profile?.avatar_url);
    const userIds = [...new Set(stories
      .filter((story) => Date.parse(story.expires_at) > Date.now())
      .map((story) => story.user_id))];
    strip.innerHTML = `<button class="story-tile story-add-tile" type="button" data-story-create>
        <span class="story-avatar-wrap">${currentAvatar}</span><span class="story-tile-label">Add story</span>
      </button>
      ${userIds.map((userId) => {
        const story = stories.find((item) => item.user_id === userId);
        const name = story?.display_name || "Gather member";
        return `<button class="story-tile" type="button" data-story-user-id="${escapeHtml(userId)}" aria-label="View ${escapeHtml(name)}'s story">
          <span class="story-avatar-wrap">${avatar(name, userId, story?.avatar_url)}</span>
          <span class="story-tile-label">${escapeHtml(name)}</span>
        </button>`;
      }).join("")}`;
  }

  function renderStoryViewer() {
    const viewer = document.querySelector("#story-viewer-dialog");
    const content = document.querySelector("#story-viewer-content");
    const userStories = activeStoriesFor(storyViewerUserId);
    if (!userStories.length) {
      if (viewer.open) viewer.close();
      return;
    }
    storyViewerIndex = Math.min(storyViewerIndex, userStories.length - 1);
    const story = userStories[storyViewerIndex];
    const name = story.display_name || "Gather member";
    const mediaUrl = safeImageUrl(story.media_url);
    const media = story.media_type === "video"
      ? `<video src="${escapeHtml(mediaUrl)}" controls playsinline aria-label="Story video"></video>`
      : `<img src="${escapeHtml(mediaUrl)}" alt="Story shared by ${escapeHtml(name)}">`;
    content.innerHTML = `<div class="story-viewer-frame">
      <div class="story-viewer-progress"><span style="width:${((storyViewerIndex + 1) / userStories.length) * 100}%"></span></div>
      <div class="story-viewer-header">${avatar(name, story.user_id, story.avatar_url)}<div class="story-viewer-author">${escapeHtml(name)}<div class="story-viewer-time">${escapeHtml(relativeTime(story.created_at))}</div></div></div>
      <div class="story-viewer-media">${media}</div>
      ${story.caption ? `<p class="story-viewer-caption">${escapeHtml(story.caption)}</p>` : ""}
      <button class="story-viewer-nav story-viewer-prev" type="button" data-story-nav="prev" aria-label="Previous story" ${storyViewerIndex === 0 ? "disabled" : ""}>‹</button>
      <button class="story-viewer-nav story-viewer-next" type="button" data-story-nav="next" aria-label="Next story" ${storyViewerIndex === userStories.length - 1 ? "disabled" : ""}>›</button>
    </div>`;
  }

  function openStoryViewer(userId) {
    storyViewerUserId = userId;
    storyViewerIndex = 0;
    renderStoryViewer();
    if (activeStoriesFor(userId).length) document.querySelector("#story-viewer-dialog").showModal();
  }

  function searchMembersHtml() {
    if (!searchTerm.trim()) return "";
    if (!authUser) return `<p class="search-empty">Sign in to find and add Gather members.</p>`;
    if (searchMembersTerm !== searchTerm.trim()) return `<p class="search-empty">Searching members…</p>`;
    if (!searchMembers.length) return `<p class="search-empty">No members match “${escapeHtml(searchTerm)}”.</p>`;
    return `<div class="search-people-grid">${searchMembers.map((person) => {
      const state = friendStateFor(person.id);
      return `<article class="friend-card card" data-search-user-id="${escapeHtml(person.id)}">
        ${avatar(person.display_name, person.id, person.avatar_url)}
        <div class="friend-info"><strong>${escapeHtml(person.display_name)}</strong><small>Gather member</small>
          <div class="friend-actions">
            <button class="secondary-button" type="button" data-action="search-member-profile" data-user-id="${escapeHtml(person.id)}">View profile</button>
            ${friendActionButton(person.id, state)}
          </div>
        </div>
      </article>`;
    }).join("")}</div>`;
  }

  function searchPostsHtml() {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return "";
    const matches = posts.filter(isActivePost).filter((post) =>
      `${post.author_name} ${post.original_author_name || ""} ${post.content} ${commentText(post.comments)}`.toLowerCase().includes(query));
    if (!matches.length) return `<p class="search-empty">No posts match “${escapeHtml(searchTerm)}”.</p>`;
    return `<div class="search-posts">${matches.map((post) => renderPost(post)).join("")}</div>`;
  }

  function searchLandingHtml() {
    const NewsUI = window.GatherNewsUI;
    const items = window.GatherNews?.getItems() || [];
    if (!NewsUI) return "";
    const topics = window.GatherNews?.trendingTopics(items) || [];
    const stories = [...items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 12);
    const userCountry = profile?.country || "";
    return `
      ${userCountry ? `<section class="search-section"><h2>Trending from ${escapeHtml(userCountry)}</h2><div class="news-trending-row">${window.GatherNews?.trendingForRegion(userCountry, items).topics.slice(0, 6).map((entry) => `<button type="button" class="news-trend-chip" data-news-topic="${escapeHtml(entry.label)}">#${escapeHtml(entry.label)}</button>`).join("")}</div></section>` : ""}
      <section class="search-section">
        <h2>Trending topics</h2>
        <div class="news-trending-row">${topics.slice(0, 8).map((entry) => `<button type="button" class="news-trend-chip" data-news-topic="${escapeHtml(entry.label)}">#${escapeHtml(entry.label)}</button>`).join("")}</div>
      </section>
      <section class="search-section">
        <h2>Latest headlines</h2>
        <div class="search-news-grid">${stories.map((item) => NewsUI.newsCard(item)).join("") || `<p class="search-empty">No headlines right now.</p>`}</div>
      </section>
      <section class="search-section">
        <h2>Find people</h2>
        <p class="search-empty">Type a name in the search box above to find Gather members and add them as friends.</p>
      </section>
    `;
  }

  function renderSearchResults(root) {
    const query = searchTerm.trim();
    if (!query) {
      root.innerHTML = searchLandingHtml();
      return;
    }
    const newsHtml = window.GatherNewsUI?.newsSearchHtml ? window.GatherNewsUI.newsSearchHtml(query) : "";
    const userCountry = profile?.country || "";
    const items = window.GatherNews?.getItems() || [];
    root.innerHTML = `
      ${userCountry ? `<section class="search-section"><h2>Trending from ${escapeHtml(userCountry)}</h2><div class="news-trending-row">${window.GatherNews?.trendingForRegion(userCountry, items).topics.slice(0, 6).map((entry) => `<button type="button" class="news-trend-chip" data-news-topic="${escapeHtml(entry.label)}">#${escapeHtml(entry.label)}</button>`).join("")}</div></section>` : ""}
      <div class="search-results-heading">
        <div><h2 class="search-results-title">Results for “${escapeHtml(query)}”</h2></div>
        <button class="secondary-button" type="button" data-action="clear-search">Clear search</button>
      </div>
      <section class="search-section">
        <h2>World news <span>${window.GatherNews ? window.GatherNews.search(query).length : 0}</span></h2>
        ${newsHtml}
      </section>
      <section class="search-section">
        <h2>People <span>${searchMembersTerm === query ? searchMembers.length : 0}</span></h2>
        ${searchMembersHtml()}
      </section>
      <section class="search-section">
        <h2>Posts</h2>
        ${authUser ? searchPostsHtml() : `<p class="search-empty">Sign in to search posts from your people.</p>`}
      </section>
    `;
  }

  function renderSearchPage() {
    const page = document.querySelector("#search-page");
    if (!page) return;
    const query = searchTerm.trim();
    document.querySelector("#search-page-title").textContent = query ? `Results for “${query}”` : "Search Gather";
    document.querySelector("#search-page-subtitle").textContent = query
      ? "World news, people and posts that match your search."
      : "World headlines, people and posts — all in one place.";
    const results = document.querySelector("#search-results");
    if (results) renderSearchResults(results);
  }

  function currentRoute() {
    return { view: activeView, filter: activeFilter, search: searchTerm, profileId: activeView === "profile" ? viewedProfileUserId || authUser?.id || null : null };
  }

  function updateBackButton() {
    const button = document.querySelector("#back-button");
    const visible = activeView !== "feed";
    if (button) button.hidden = !visible;
    document.body.classList.toggle("back-visible", visible);
  }

  // Remember where we came from so the back arrow can step through views.
  function rememberRoute(previous) {
    if (navigatingHistory || !previous) return;
    if (previous.view === activeView && previous.search === searchTerm) return;
    viewHistory.push(previous);
    if (viewHistory.length > 40) viewHistory.shift();
  }

  function restoreRoute(route) {
    navigatingHistory = true;
    activeView = route.view || "feed";
    activeFilter = route.filter || (activeView === "saved" ? "saved" : "all");
    searchTerm = route.search || "";
    const input = document.querySelector("#search-input");
    if (input) input.value = searchTerm;
    if (activeView === "profile") {
      const profileId = route.profileId || authUser?.id || null;
      viewedProfileUserId = profileId;
      if (profileId === authUser?.id) viewedProfile = profile;
      profilePosts = [];
      if (profileId && profileId !== authUser?.id) void loadProfileView(profileId);
      else if (profileId) void loadProfilePosts(profileId);
    }
    if (activeView === "search" && searchTerm.length >= 2) void searchGatherMembers(searchTerm);
    document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === activeFilter));
    renderFeed();
    navigatingHistory = false;
  }

  async function loadProfileView(userId) {
    try {
      const data = await loadProfileData(userId);
      if (!data || activeView !== "profile" || viewedProfileUserId !== userId) return;
      viewedProfile = data;
      renderFeed();
    } catch (error) {
      showError("Couldn't open this member's profile.", error);
    }
  }

  function goBack() {
    const previous = viewHistory.pop();
    if (previous) {
      restoreRoute(previous);
      return;
    }
    activeView = "feed";
    activeFilter = "all";
    searchTerm = "";
    const input = document.querySelector("#search-input");
    if (input) input.value = "";
    document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === "all"));
    renderFeed();
  }

  // Smart navigation: remembers the current route, then moves to the new view.
  function navigateTo(view, { filter = null, search = null, profileId = null, remember = true } = {}) {
    const previous = currentRoute();
    if (remember) rememberRoute(previous);
    const nextFilter = filter ?? (view === "saved" ? "saved" : "all");
    const nextSearch = search ?? "";
    activeView = view;
    activeFilter = nextFilter;
    searchTerm = nextSearch;
    const input = document.querySelector("#search-input");
    if (input) input.value = nextSearch;
    if (view === "profile") {
      viewedProfileUserId = profileId || authUser?.id || null;
      viewedProfile = viewedProfileUserId === authUser?.id ? profile : null;
      profilePosts = [];
      if (viewedProfileUserId && viewedProfileUserId !== authUser?.id) void loadProfileView(viewedProfileUserId);
      else if (viewedProfileUserId) void loadProfilePosts(viewedProfileUserId);
    }
    if (view === "communities") {
      activeCommunityId = null;
      activeCommunityRolesOpen = false;
      communityRoleCandidates = [];
    }
    if (view === "search" && nextSearch.length >= 2) void searchGatherMembers(nextSearch);
    document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === activeFilter));
    document.querySelectorAll("[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === activeView));
    renderFeed();
  }

  async function searchGatherMembers(query) {
    const revision = ++searchMembersRevision;
    const term = query.trim();
    if (!authUser || term.length < 2) {
      searchMembers = [];
      searchMembersTerm = term;
      if (activeView === "search") renderFeed();
      return;
    }
    const { data, error } = await client.rpc("search_gather_members", { p_query: term });
    if (revision !== searchMembersRevision) return;
    if (error) {
      console.warn("Couldn't search Gather members.", error);
      searchMembers = [];
    } else {
      searchMembers = data || [];
    }
    searchMembersTerm = term;
    if (activeView === "search" && searchTerm.trim() === term) renderFeed();
  }

  // Refresh the search screen when new headlines arrive (highlight + results).
  window.GatherNews?.subscribe(() => {
    if (activeView === "search") renderSearchPage();
  });

  function renderFeed() {
    renderStories();
    if (activeView === "profile") {
      const profileId = viewedProfileUserId || authUser?.id;
      if (profileId) window.sessionStorage.setItem(profileViewKey, profileId);
    } else {
      window.sessionStorage.removeItem(profileViewKey);
    }
    const feed = document.querySelector("#feed");
    const filtered = visiblePosts();
    if (!authUser) {
      feed.innerHTML = `<div class="empty-state"><div class="empty-icon">✿</div><strong>Sign in to join in</strong>Create an account or sign in to see the shared feed and post with your people.</div>`;
    } else if (!filtered.length) {
      const message = activeView === "saved" || activeFilter === "saved" ? "Save a post and it will be waiting here." : "Be the first to share a little moment.";
      feed.innerHTML = `<div class="empty-state"><div class="empty-icon">✿</div><strong>It's a little quiet here</strong>${message}</div>`;
    } else {
      feed.innerHTML = filtered.map((post) => renderPost(post)).join("");
    }
    const isSearchView = activeView === "search";
    document.querySelector("#saved-count").textContent = posts.filter((post) => isActivePost(post) && post.saved).length;
    document.querySelector("#feed-heading").textContent = activeView === "saved" || activeFilter === "saved" ? "Saved for later" :
      activeView === "friends" ? "Your people" : "From your people";
    document.querySelector("#feed-subheading").textContent = activeView === "saved" || activeFilter === "saved" ? "The posts you've tucked away" :
      "The latest little moments from your friends";
    const isProfileView = activeView === "profile";
    const isCommunitiesView = activeView === "communities";
    const isSettingsView = activeView === "settings";
    const isMessagesView = activeView === "messages";
    const isGamesView = activeView === "games";
    const isMarketplaceView = activeView === "marketplace";
    const isDatingView = activeView === "dating";
    const isFriendsView = activeView === "friends";
    const isNotificationsView = activeView === "notifications";
    const isFeedView = !isProfileView && !isCommunitiesView && !isSettingsView && !isMessagesView && !isGamesView && !isMarketplaceView && !isDatingView && !isFriendsView && !isNotificationsView && !isSearchView;
    document.querySelector("#feed-page").hidden = !isFeedView;
    document.querySelector("#search-page").hidden = !isSearchView;
    if (isSearchView) renderSearchPage();
    document.querySelector(".layout").classList.toggle("search-mode", isSearchView);
    updateBackButton();
    document.querySelector("#profile-page").hidden = !isProfileView;
    document.querySelector("#communities-page").hidden = !isCommunitiesView;
    document.querySelector("#settings-page").hidden = !isSettingsView;
    document.querySelector("#messages-page").hidden = !isMessagesView;
    document.querySelector("#games-page").hidden = !isGamesView;
    document.querySelector("#marketplace-page").hidden = !isMarketplaceView;
    document.querySelector("#dating-page").hidden = !isDatingView;
    document.querySelector("#friends-page").hidden = !isFriendsView;
    document.querySelector("#notifications-page").hidden = !isNotificationsView;
    document.querySelector(".layout").classList.toggle("profile-mode", isProfileView);
    document.querySelector(".layout").classList.toggle("communities-mode", isCommunitiesView);
    document.querySelector(".layout").classList.toggle("settings-mode", isSettingsView);
    document.querySelector(".layout").classList.toggle("messages-mode", isMessagesView);
    document.querySelector(".layout").classList.toggle("games-mode", isGamesView);
    document.querySelector(".layout").classList.toggle("marketplace-mode", isMarketplaceView);
    document.querySelector(".layout").classList.toggle("dating-mode", isDatingView);
    document.querySelector(".layout").classList.toggle("friends-mode", isFriendsView);
    document.querySelector(".layout").classList.toggle("notifications-mode", isNotificationsView);
    if (isProfileView) renderProfilePage();
    if (isCommunitiesView) renderCommunities();
    if (isSettingsView) renderSettingsPage();
    if (isMessagesView) renderMessagesPage();
    if (isGamesView) window.GatherGames?.render();
    if (isFriendsView) { if (!friends.length) void loadFriends(); renderFriendsPage(); }
    if (isMarketplaceView) { if (!marketplaceLoaded) void loadMarketplace(); renderMarketplacePage(); }
    if (isDatingView) { if (!datingLoaded) void loadDating(); renderDatingPage(); }
    if (isNotificationsView) { void loadNotifications({ markRead: true }); renderNotificationsPage(); }
    renderUnreadMessageBadge();
    renderNotificationBadge();
    document.querySelectorAll("[data-view]").forEach((button) => {
      const selected = button.dataset.view === activeView;
      button.classList.toggle("active", selected);
      if (selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    focusSharedPost();
  }

  function messagePeerId(message) {
    return message.sender_id === authUser?.id ? message.recipient_id : message.sender_id;
  }

  function messageTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function renderUnreadMessageBadge() {
    const unreadCount = authUser
      ? messages.filter((message) => message.recipient_id === authUser.id && !message.read_at).length
      : 0;
    const showBadges = window.GatherSettings.get("showBadges");
    const count = document.querySelector("#messages-count");
    const mobileCount = document.querySelector("#mobile-messages-count");
    count.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    if (mobileCount) mobileCount.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    count.hidden = unreadCount === 0 || !showBadges;
    if (mobileCount) mobileCount.hidden = unreadCount === 0 || !showBadges;
    document.querySelector("#messages-unread-badge").hidden = unreadCount === 0 || !showBadges;
    document.querySelector("#messages-button").setAttribute(
      "aria-label",
      unreadCount ? `Messages, ${unreadCount} unread` : "Messages",
    );
  }

  function renderMessageRecipientResults() {
    const results = document.querySelector("#message-recipient-results");
    if (!messageSearchOpen) {
      results.hidden = true;
      results.innerHTML = "";
      return;
    }
    const query = document.querySelector("#message-recipient-search").value.trim();
    results.hidden = false;
    if (!authUser) {
      results.innerHTML = `<p class="message-list-empty">Sign in to find members and send messages.</p>`;
      return;
    }
    if (query.length < 2) {
      results.innerHTML = `<p class="message-list-empty">Enter at least 2 characters to find a member.</p>`;
      return;
    }
    results.innerHTML = messageRecipientResults.length
      ? messageRecipientResults.map((person) => `
        <button class="message-contact-row" type="button" data-message-user-id="${escapeHtml(person.id)}">
          ${avatar(person.display_name, person.id, person.avatar_url)}
          <span class="message-contact-copy"><strong>${escapeHtml(person.display_name)}</strong><small>Start a conversation</small></span>
        </button>`).join("")
      : `<p class="message-list-empty">No members match that name.</p>`;
  }

  function renderMessagesPage() {
    const search = document.querySelector("#message-recipient-search");
    const newMessageButton = document.querySelector("#messages-new-button");
    search.disabled = !authUser;
    newMessageButton.disabled = !authUser;
    renderMessageRecipientResults();
    const threadList = document.querySelector("#message-thread-list");

    const acceptedMessages = messages.filter((m) => m.status === "accepted");
    const requestMessages = messages.filter((m) => m.status === "requested" && m.recipient_id === authUser?.id);

    const acceptedThreads = new Map();
    acceptedMessages.forEach((message) => {
      const peerId = messagePeerId(message);
      const previous = acceptedThreads.get(peerId);
      if (!previous || new Date(message.created_at) > new Date(previous.created_at)) acceptedThreads.set(peerId, message);
    });
    const acceptedThreadsList = [...acceptedThreads.entries()].sort((left, right) =>
      new Date(right[1].created_at) - new Date(left[1].created_at));

    const requestThreads = new Map();
    requestMessages.forEach((message) => {
      const peerId = message.sender_id;
      const previous = requestThreads.get(peerId);
      if (!previous || new Date(message.created_at) > new Date(previous.created_at)) requestThreads.set(peerId, message);
    });
    const requestThreadsList = [...requestThreads.entries()].sort((left, right) =>
      new Date(right[1].created_at) - new Date(left[1].created_at));

    let requestHtml = "";
    if (requestThreadsList.length) {
      requestHtml = `
        <h3 class="message-requests-title">Message Requests</h3>
        <div class="message-requests-list">
          ${requestThreadsList.map(([peerId, latest]) => {
            const person = messageContacts.get(peerId) || { display_name: "Gather member", avatar_url: "" };
            return `<button class="message-contact-row message-request-row ${activeMessageUserId === peerId ? "selected" : ""}" type="button" data-message-user-id="${escapeHtml(peerId)}">
              ${avatar(person.display_name, peerId, person.avatar_url)}
              <span class="message-contact-copy"><strong>${escapeHtml(person.display_name)}</strong><small>${escapeHtml(latest.body)}</small></span>
              <div class="message-request-actions">
                <button type="button" class="message-request-accept" data-action="accept-message-request" data-user-id="${escapeHtml(peerId)}">Accept</button>
                <button type="button" class="message-request-reject" data-action="reject-message-request" data-user-id="${escapeHtml(peerId)}">Reject</button>
              </div>
            </button>`;
          }).join("")}
        </div>`;
    }

    threadList.innerHTML = `
      ${requestHtml}
      ${acceptedThreadsList.length ? `
        <h3 class="message-conversations-title">Conversations</h3>
        <div class="message-threads-list">
          ${acceptedThreadsList.map(([peerId, latest]) => {
            const person = messageContacts.get(peerId) || { display_name: "Gather member", avatar_url: "" };
            const unreadCount = acceptedMessages.filter((message) =>
              message.sender_id === peerId && message.recipient_id === authUser?.id && !message.read_at).length;
            return `<button class="message-contact-row ${activeMessageUserId === peerId ? "selected" : ""}" type="button" data-message-user-id="${escapeHtml(peerId)}">
              ${avatar(person.display_name, peerId, person.avatar_url)}
              <span class="message-contact-copy"><strong>${escapeHtml(person.display_name)}</strong><small>${escapeHtml(latest.body)}</small></span>
              ${unreadCount ? `<span class="message-unread-count">${unreadCount > 99 ? "99+" : unreadCount}</span>` : ""}
            </button>`;
          }).join("")}
        </div>
      ` : `<p class="message-list-empty">${authUser ? "No conversations yet. Find a member above to say hello." : "Sign in to start messaging other members."}</p>`}
    `;

    const conversation = document.querySelector("#message-conversation");
    if (!authUser) {
      conversation.innerHTML = `<div class="message-conversation-empty"><div><strong>Private messages</strong>Sign in to start a private conversation with another Gather member.</div></div>`;
      return;
    }
    const person = activeMessageUserId
      ? messageContacts.get(activeMessageUserId) || { id: activeMessageUserId, display_name: "Gather member", avatar_url: "" }
      : null;
    if (!person) {
      conversation.innerHTML = `<div class="message-conversation-empty"><div><strong>Your conversations</strong>Choose a conversation or find a member to send a private message.</div></div>`;
      return;
    }
    const isRequest = requestThreads.has(activeMessageUserId);
    const thread = messages.filter((message) =>
      (message.sender_id === authUser.id && message.recipient_id === activeMessageUserId) ||
      (message.sender_id === activeMessageUserId && message.recipient_id === authUser.id))
      .sort((left, right) => new Date(left.created_at) - new Date(right.created_at));

    if (isRequest) {
      conversation.innerHTML = `
        <header class="message-conversation-header">${avatar(person.display_name, activeMessageUserId, person.avatar_url)}<div><strong>${escapeHtml(person.display_name)}</strong><span class="message-request-badge">Message Request</span></div></header>
        <div class="message-list">${thread.length ? thread.map((message) => `
          <div class="message-bubble ${message.sender_id === authUser.id ? "own" : ""}">
            ${escapeHtml(message.body)}<time class="message-time">${escapeHtml(messageTime(message.created_at))}</time>
          </div>`).join("") : `<div class="message-conversation-empty"><div><strong>Message Request</strong>${person.display_name} has sent you a message. Accept to start a conversation.</div></div>`}
        </div>
        <div class="message-request-actions-bar">
          <button type="button" class="primary-button" data-action="accept-message-request" data-user-id="${escapeHtml(activeMessageUserId)}">Accept Request</button>
          <button type="button" class="secondary-button" data-action="reject-message-request" data-user-id="${escapeHtml(activeMessageUserId)}">Reject</button>
        </div>`;
      return;
    }

    conversation.innerHTML = `
      <header class="message-conversation-header">${avatar(person.display_name, activeMessageUserId, person.avatar_url)}<div><strong>${escapeHtml(person.display_name)}</strong><small>Private conversation</small></div></header>
      <div class="message-list">${thread.length ? thread.map((message) => `
        <div class="message-bubble ${message.sender_id === authUser.id ? "own" : ""}">
          ${escapeHtml(message.body)}<time class="message-time">${escapeHtml(messageTime(message.created_at))}</time>
        </div>`).join("") : `<div class="message-conversation-empty"><div><strong>Say hello to ${escapeHtml(person.display_name)}</strong>Your messages are private between the two of you.</div></div>`}
      </div>
      <form id="message-compose-form" class="message-compose-form">
        <textarea name="body" maxlength="2000" rows="1" placeholder="Write a message..." aria-label="Write a message" required></textarea>
        <button class="primary-button" type="submit">Send <span>↗</span></button>
      </form>`;
    const messageList = conversation.querySelector(".message-list");
    messageList.scrollTop = messageList.scrollHeight;
  }

  async function loadMessages() {
    if (!authUser) {
      messages = [];
      messageContacts.clear();
      renderUnreadMessageBadge();
      return;
    }
    const { data, error } = await client.from("messages")
      .select("id, sender_id, recipient_id, body, status, created_at, read_at")
      .or(`sender_id.eq.${authUser.id},recipient_id.eq.${authUser.id}`)
      .order("created_at", { ascending: false });
    if (error) {
      showError("Couldn't load your messages.", error);
      return;
    }
    const nextMessages = (data || []).reverse();
    const peerIds = [...new Set(nextMessages.map(messagePeerId))];
    if (peerIds.length) {
      const profilesResult = await client.from("profiles")
        .select("id, display_name, avatar_url")
        .in("id", peerIds);
      if (profilesResult.error) {
        showError("Couldn't load message participants.", profilesResult.error);
        return;
      }
      (profilesResult.data || []).forEach((person) => messageContacts.set(person.id, person));
    }
    messages = nextMessages;
    renderUnreadMessageBadge();
    if (activeView === "messages") renderMessagesPage();
  }

  async function refreshMessages() {
    await loadMessages();
    if (activeView === "messages" && activeMessageUserId) await markMessagesRead(activeMessageUserId);
  }

  async function searchMessageMembers(query) {
    const revision = ++messageSearchRevision;
    messageRecipientResults = [];
    if (!authUser || query.trim().length < 2) {
      renderMessageRecipientResults();
      return;
    }
    const { data, error } = await client.rpc("search_gather_members", { p_query: query.trim() });
    if (revision !== messageSearchRevision) return;
    if (error) {
      showError("Couldn't search Gather members.", error);
      renderMessageRecipientResults();
      return;
    }
    messageRecipientResults = data || [];
    messageRecipientResults.forEach((person) => messageContacts.set(person.id, person));
    renderMessageRecipientResults();
  }

  async function markMessagesRead(peerId) {
    if (!authUser) return;
    const unread = messages.filter((message) =>
      message.sender_id === peerId && message.recipient_id === authUser.id && !message.read_at);
    if (!unread.length) return;
    const readAt = new Date().toISOString();
    unread.forEach((message) => { message.read_at = readAt; });
    renderUnreadMessageBadge();
    renderMessagesPage();
    const { error } = await client.from("messages")
      .update({ read_at: readAt })
      .eq("sender_id", peerId)
      .eq("recipient_id", authUser.id)
      .is("read_at", null);
    if (error) {
      showError("Couldn't mark messages as read.", error);
      await loadMessages();
    }
  }

  async function openMessageConversation(userId, person = null) {
    if (!authUser) {
      openAccountDialog();
      showToast("Sign in to send private messages.");
      return;
    }
    if (!userId || userId === authUser.id) return;
    if (person) messageContacts.set(userId, person);
    activeMessageUserId = userId;
    messageSearchOpen = false;
    document.querySelector("#message-recipient-search").value = "";
    messageRecipientResults = [];
    navigateTo("messages");
    await markMessagesRead(userId);
    document.querySelector("#message-compose-form")?.elements.body.focus();
  }

  async function sendSupabaseMessage(event) {
    event.preventDefault();
    const form = event.target;
    const body = form.elements.body.value.trim();
    if (!authUser || !activeMessageUserId || !body || body.length > 2000) return;
    const { error } = await client.rpc("send_gather_message", {
      p_recipient_id: activeMessageUserId,
      p_body: body,
    });
    if (error) {
      showError("Your message couldn't be sent.", error);
      return;
    }
    form.reset();
    await loadMessages();
    document.querySelector("#message-compose-form")?.elements.body.focus();
  }

  async function acceptMessageRequest(userId) {
    if (!authUser || !userId) return;
    const requestMessages = messages.filter((m) => m.status === "requested" && m.recipient_id === authUser.id && m.sender_id === userId);
    if (!requestMessages.length) return;
    const { error } = await client.rpc("accept_message_request", { p_message_id: requestMessages[0].id });
    if (error) {
      showError("Couldn't accept message request.", error);
      return;
    }
    await loadMessages();
    renderMessagesPage();
    showToast("Message request accepted.");
  }

  async function rejectMessageRequest(userId) {
    if (!authUser || !userId) return;
    const requestMessages = messages.filter((m) => m.status === "requested" && m.recipient_id === authUser.id && m.sender_id === userId);
    if (!requestMessages.length) return;
    const { error } = await client.rpc("reject_message_request", { p_message_id: requestMessages[0].id });
    if (error) {
      showError("Couldn't reject message request.", error);
      return;
    }
    await loadMessages();
    renderMessagesPage();
    showToast("Message request rejected.");
  }

  function focusSharedPost() {
    if (!pendingSharedPostId) return;
    const postCard = [...document.querySelectorAll("#feed [data-post-id], #profile-posts [data-post-id]")]
      .find((element) => element.dataset.postId === pendingSharedPostId && !element.closest("[hidden]"));
    if (!postCard) return;
    pendingSharedPostId = null;
    requestAnimationFrame(() => {
      postCard.scrollIntoView({ behavior: "smooth", block: "center" });
      postCard.classList.add("shared-post-highlight");
      window.setTimeout(() => postCard.classList.remove("shared-post-highlight"), 2400);
    });
  }

  async function openMemberProfile(userId) {
    if (!authUser) {
      openAccountDialog();
      showToast("Sign in to view member profiles.");
      return;
    }
    if (!userId) return;
    if (userId === authUser.id) {
      viewedProfileUserId = userId;
      viewedProfile = profile;
      profilePosts = [];
      navigateTo("profile", { profileId: userId, remember: true });
      void loadProfilePosts(userId);
      return;
    }
    try {
      const data = await loadProfileData(userId);
      if (!data) {
        showToast("This Gather profile isn't available.");
        return;
      }
      viewedProfile = data;
      viewedProfileUserId = userId;
      profilePosts = [];
      navigateTo("profile", { profileId: userId, remember: true });
      void loadProfilePosts(userId);
    } catch (error) {
      showError("Couldn't open this member's profile.", error);
    }
  }

  // ---------- Friends ----------
  async function loadFriends() {
    if (!authUser) {
      friends = [];
      if (activeView === "friends") renderFriendsPage();
      return;
    }
    const { data, error } = await client.rpc("list_friendships");
    if (error) {
      showError("Couldn't load your friends.", error);
      return;
    }
    friends = data || [];
    if (activeView === "friends") renderFriendsPage();
    if (activeView === "profile") renderProfilePage();
  }

  function friendStateFor(userId) {
    const row = friends.find((item) => item.other_id === userId);
    if (!row) return "";
    if (row.status === "accepted") return "friend";
    return row.direction === "outgoing" ? "outgoing" : "incoming";
  }

  function friendActionButton(userId, state) {
    if (state === "friend") return `<button class="secondary-button" type="button" data-action="friend-remove" data-user-id="${escapeHtml(userId)}">Remove friend</button>`;
    if (state === "outgoing") return `<button class="secondary-button" type="button" data-action="friend-cancel" data-user-id="${escapeHtml(userId)}">Request sent · Cancel</button>`;
    if (state === "incoming") return `<button class="primary-button" type="button" data-action="friend-accept" data-user-id="${escapeHtml(userId)}">Accept friend</button><button class="secondary-button" type="button" data-action="friend-decline" data-user-id="${escapeHtml(userId)}">Decline</button>`;
    return `<button class="primary-button" type="button" data-action="friend-add" data-user-id="${escapeHtml(userId)}">＋ Add friend</button>`;
  }

  function renderFriendsPage() {
    const root = document.querySelector("#friends-page");
    if (!authUser) {
      root.innerHTML = `<div class="friends-heading"><div><p class="eyebrow">YOUR PEOPLE</p><h1>Friends</h1><p>Add people you know and keep up with them on Gather.</p></div></div><div class="empty-state"><div class="empty-icon">♟</div><strong>Sign in to add friends</strong>Create an account or sign in to send and accept friend requests.<button class="primary-button" type="button" data-action="friends-sign-in">Sign in or create account</button></div>`;
      return;
    }
    const accepted = friends.filter((item) => item.status === "accepted");
    const incoming = friends.filter((item) => item.status === "pending" && item.direction === "incoming");
    const outgoing = friends.filter((item) => item.status === "pending" && item.direction === "outgoing");
    const card = (item, extraButtons = "") => `
      <article class="friend-card card" data-friend-id="${escapeHtml(item.other_id)}">
        ${avatar(item.other_name, item.other_id, item.avatar_url)}
        <div class="friend-info"><strong>${escapeHtml(item.other_name || "Gather member")}</strong><small>${item.status === "accepted" ? "Friend" : item.direction === "incoming" ? "Wants to be friends" : "Friend request sent"}</small>
          <div class="friend-actions">
            <button class="secondary-button" type="button" data-action="friend-message" data-user-id="${escapeHtml(item.other_id)}">Message</button>
            <button class="secondary-button" type="button" data-action="friend-profile" data-user-id="${escapeHtml(item.other_id)}">View profile</button>
            ${extraButtons}
          </div>
        </div>
      </article>`;
    const results = friendSearchResults.length
      ? friendSearchResults.map((person) => {
        const state = friendStateFor(person.id);
        return `<article class="friend-card card" data-search-user-id="${escapeHtml(person.id)}">
          ${avatar(person.display_name, person.id, person.avatar_url)}
          <div class="friend-info"><strong>${escapeHtml(person.display_name)}</strong><small>Gather member</small>
            <div class="friend-actions">${friendActionButton(person.id, state)}</div>
          </div>
        </article>`;
      }).join("")
      : `<p class="friends-empty">${friendQuery.trim().length >= 2 ? "No members match that name." : "Search by name to find people to add."}</p>`;
    root.innerHTML = `
      <div class="friends-heading">
        <div><p class="eyebrow">YOUR PEOPLE</p><h1>Friends</h1><p>Find people on Gather and add each other as friends.</p></div>
      </div>
      <div class="marketplace-toolbar">
        <input id="friend-search-input" type="search" autocomplete="off" placeholder="Search members by name" aria-label="Search members by name" value="${escapeHtml(friendQuery)}">
      </div>
      <div class="friends-grid">${results}</div>
      ${incoming.length ? `<h2 class="friends-section-title">Friend requests (${incoming.length})</h2><div class="friends-grid">${incoming.map((item) => card(item, `<button class="primary-button" type="button" data-action="friend-accept" data-user-id="${escapeHtml(item.other_id)}">Accept</button><button class="secondary-button" type="button" data-action="friend-decline" data-user-id="${escapeHtml(item.other_id)}">Decline</button>`)).join("")}</div>` : ""}
      ${outgoing.length ? `<h2 class="friends-section-title">Sent requests</h2><div class="friends-grid">${outgoing.map((item) => card(item, `<button class="secondary-button" type="button" data-action="friend-cancel" data-user-id="${escapeHtml(item.other_id)}">Cancel</button>`)).join("")}</div>` : ""}
      <h2 class="friends-section-title">Your friends (${accepted.length})</h2>
      ${accepted.length ? `<div class="friends-grid">${accepted.map((item) => card(item, `<button class="secondary-button" type="button" data-action="friend-remove" data-user-id="${escapeHtml(item.other_id)}">Remove</button>`)).join("")}</div>` : `<p class="friends-empty">No friends yet. Search for someone above to send a friend request.</p>`}
    `;
  }

  async function searchFriendMembers(query) {
    const revision = ++friendSearchRevision;
    friendSearchResults = [];
    if (!authUser || query.trim().length < 2) {
      renderFriendsPage();
      return;
    }
    const { data, error } = await client.rpc("search_gather_members", { p_query: query.trim() });
    if (revision !== friendSearchRevision) return;
    if (error) {
      showError("Couldn't search Gather members.", error);
      renderFriendsPage();
      return;
    }
    friendSearchResults = data || [];
    renderFriendsPage();
  }

  async function handleFriendAction(button) {
    const userId = button.dataset.userId;
    if (!userId) return;
    const action = button.dataset.action;
    try {
      if (action === "friend-message") {
        const person = friends.find((item) => item.other_id === userId);
        void openMessageConversation(userId, person ? { id: person.other_id, display_name: person.other_name, avatar_url: person.avatar_url } : null);
        return;
      }
      if (action === "friend-profile") {
        void openMemberProfile(userId);
        return;
      }
      let result;
      if (action === "friend-add") result = await client.rpc("send_friend_request", { p_user_id: userId });
      else if (action === "friend-accept") result = await client.rpc("respond_friend_request", { p_user_id: userId, p_accept: true });
      else if (action === "friend-decline") result = await client.rpc("respond_friend_request", { p_user_id: userId, p_accept: false });
      else if (action === "friend-cancel" || action === "friend-remove") result = await client.rpc("remove_friend", { p_user_id: userId });
      else return;
      if (result.error) {
        showError("That friend change couldn't be saved.", result.error);
        return;
      }
      await loadFriends();
      if (activeView === "profile") renderProfilePage();
      if (activeView === "friends") renderFriendsPage();
      showToast(action === "friend-add" ? "Friend request sent." : action === "friend-accept" ? "You're now friends." : action === "friend-decline" ? "Friend request declined." : action === "friend-cancel" ? "Friend request cancelled." : "Friend removed.");
    } catch (error) {
      showError("That friend change couldn't be saved.", error);
    }
  }

  // ---------- Marketplace ----------
  async function loadMarketplace() {
    if (!authUser) {
      marketplaceListings = [];
      marketplaceLoaded = true;
      if (activeView === "marketplace") renderMarketplacePage();
      return;
    }
    const { data, error } = await client.from("marketplace_listings")
      .select("id, seller_id, title, description, price, currency, category, location, image_url, image_urls, status, created_at")
      .in("status", ["active", "sold"])
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      showError("Couldn't load Marketplace listings.", error);
      return;
    }
    const rows = data || [];
    const sellerIds = [...new Set(rows.map((row) => row.seller_id))];
    const sellers = new Map();
    if (sellerIds.length) {
      const sellerResult = await client.from("profiles")
        .select("id, display_name, avatar_url")
        .in("id", sellerIds);
      (sellerResult.data || []).forEach((person) => sellers.set(person.id, person));
    }
    marketplaceListings = rows.map((row) => ({ ...row, seller: sellers.get(row.seller_id) || null }));
    marketplaceLoaded = true;
    if (activeView === "marketplace") renderMarketplacePage();
  }

  function marketplaceCategoryLabel(value) {
    return { electronics: "Electronics", furniture: "Furniture", clothing: "Clothing", home: "Home & garden", books: "Books", sports: "Sports", services: "Services", vehicles: "Vehicles", other: "Other" }[value] || "Other";
  }

  const marketplaceCurrencies = {
    USD: { symbol: "$", decimals: 2 }, EUR: { symbol: "€", decimals: 2 }, GBP: { symbol: "£", decimals: 2 },
    NGN: { symbol: "₦", decimals: 2 }, GHS: { symbol: "GH₵", decimals: 2 }, KES: { symbol: "KSh", decimals: 2 },
    ZAR: { symbol: "R", decimals: 2 }, CAD: { symbol: "CA$", decimals: 2 }, AUD: { symbol: "A$", decimals: 2 },
    INR: { symbol: "₹", decimals: 2 }, JPY: { symbol: "¥", decimals: 0 }, CNY: { symbol: "¥", decimals: 2 },
    BRL: { symbol: "R$", decimals: 2 }, AED: { symbol: "AED ", decimals: 2 }, CHF: { symbol: "CHF ", decimals: 2 },
    SEK: { symbol: "kr ", decimals: 2 }, PHP: { symbol: "₱", decimals: 2 }, IDR: { symbol: "Rp ", decimals: 0 },
  };

  function formatListingPrice(price, currency) {
    if (price == null || price === "") return "Free / make offer";
    const code = marketplaceCurrencies[currency] ? currency : "USD";
    const { symbol, decimals } = marketplaceCurrencies[code];
    const value = Number(price);
    if (!Number.isFinite(value)) return `${code} ${price}`;
    const formatted = value.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return `${symbol}${formatted}`;
  }

  function listingPhotos(item) {
    const urls = Array.isArray(item.image_urls) ? item.image_urls.map((url) => safeImageUrl(url)).filter(Boolean) : [];
    if (!urls.length) {
      const single = safeImageUrl(item.image_url);
      if (single) urls.push(single);
    }
    return urls;
  }

  function renderMarketplacePage() {
    const root = document.querySelector("#marketplace-page");
    if (!authUser) {
      root.innerHTML = `<div class="marketplace-heading"><div><p class="eyebrow">BUY &amp; SELL</p><h1>Marketplace</h1><p>Buy and sell things with people nearby.</p></div></div><div class="empty-state"><div class="empty-icon">▧</div><strong>Sign in to explore Marketplace</strong>Create an account or sign in to browse and post listings.<button class="primary-button" type="button" data-action="marketplace-sign-in">Sign in or create account</button></div>`;
      return;
    }
    const query = marketplaceQuery.trim().toLowerCase();
    const visible = marketplaceListings.filter((item) => {
      if (marketplaceCategory !== "all" && item.category !== marketplaceCategory) return false;
      if (!query) return true;
      return `${item.title} ${item.description || ""} ${item.location || ""} ${item.seller?.display_name || ""}`.toLowerCase().includes(query);
    });
    const cards = visible.map((item) => {
      const isSeller = item.seller_id === authUser.id;
      const photos = listingPhotos(item);
      return `<article class="listing-card card" data-listing-id="${escapeHtml(item.id)}">
        <div class="listing-photo">${photos[0] ? `<img src="${escapeHtml(photos[0])}" alt="">` : "▧"}${photos.length > 1 ? `<span class="listing-photo-count">${photos.length} photos</span>` : ""}</div>
        <div class="listing-body">
          ${item.status === "sold" ? `<span class="listing-sold-badge">SOLD</span>` : ""}
          <h2>${escapeHtml(item.title)}</h2>
          <span class="listing-price ${item.status === "sold" ? "sold" : ""}">${formatListingPrice(item.price, item.currency)}</span>
          <span class="listing-meta">${escapeHtml(marketplaceCategoryLabel(item.category))}${item.location ? ` · ${escapeHtml(item.location)}` : ""}${item.seller?.display_name ? ` · by ${escapeHtml(item.seller.display_name)}` : ""}</span>
          ${photos.length > 1 ? `<div class="listing-gallery">${photos.map((photo) => `<img src="${escapeHtml(photo)}" alt="">`).join("")}</div>` : ""}
          ${item.description ? `<p class="listing-description">${escapeHtml(item.description)}</p>` : ""}
          <div class="listing-actions">
            ${isSeller ? `<button class="secondary-button" type="button" data-action="listing-toggle" data-listing-id="${escapeHtml(item.id)}">${item.status === "sold" ? "Mark available" : "Mark sold"}</button>` : `<button class="primary-button" type="button" data-action="listing-message" data-seller-id="${escapeHtml(item.seller_id)}">Message seller</button>`}
          </div>
        </div>
      </article>`;
    }).join("");
    root.innerHTML = `
      <div class="marketplace-heading">
        <div><p class="eyebrow">BUY &amp; SELL</p><h1>Marketplace</h1><p>Buy and sell things with people nearby.</p></div>
        <button class="primary-button" type="button" data-action="listing-create">＋ Sell something</button>
      </div>
      <div class="marketplace-toolbar">
        <input id="marketplace-search-input" type="search" autocomplete="off" placeholder="Search Marketplace" aria-label="Search Marketplace" value="${escapeHtml(marketplaceQuery)}">
        <select id="marketplace-category-filter" aria-label="Category">
          <option value="all" ${marketplaceCategory === "all" ? "selected" : ""}>All categories</option>
          ${["electronics", "furniture", "clothing", "home", "books", "sports", "services", "vehicles", "other"].map((value) => `<option value="${value}" ${marketplaceCategory === value ? "selected" : ""}>${marketplaceCategoryLabel(value)}</option>`).join("")}
        </select>
      </div>
      ${visible.length ? `<div class="marketplace-grid">${cards}</div>` : `<div class="empty-state"><div class="empty-icon">▧</div><strong>No listings yet</strong>${marketplaceListings.length ? "Try another search or category." : "Be the first to list something for sale."}</div>`}
    `;
    const searchInput = root.querySelector("#marketplace-search-input");
    if (searchInput && document.activeElement !== searchInput) {
      searchInput.addEventListener("input", (event) => {
        const position = event.target.selectionStart;
        marketplaceQuery = event.target.value;
        renderMarketplacePage();
        const next = document.querySelector("#marketplace-search-input");
        if (next) { next.focus(); if (position != null) next.setSelectionRange(position, position); }
      });
    }
  }

  function renderListingPhotoPreview() {
    const preview = document.querySelector("#listing-photo-preview");
    preview.hidden = !pendingListingImageData.length;
    preview.innerHTML = pendingListingImageData.length
      ? `<div class="listing-photo-grid">${pendingListingImageData.map((data, index) => `<div class="listing-photo-item"><img src="${escapeHtml(data)}" alt="Listing photo ${index + 1}"><button type="button" class="remove-listing-photo" data-index="${index}" aria-label="Remove photo ${index + 1}">×</button>${index === 0 ? `<span class="listing-photo-main">COVER</span>` : ""}</div>`).join("")}</div>`
      : "";
  }

  function openListingDialog() {
    if (!authUser) {
      openAccountDialog();
      showToast("Sign in to list something for sale.");
      return;
    }
    const form = document.querySelector("#listing-form");
    form.reset();
    pendingListingImageData = [];
    renderListingPhotoPreview();
    document.querySelector("#listing-dialog").showModal();
  }

  async function submitListingForm(event) {
    event.preventDefault();
    if (!authUser) return;
    const form = event.currentTarget;
    const title = form.elements.title.value.trim();
    if (!title) {
      showToast("Add a title for your listing.");
      return;
    }
    const priceValue = form.elements.price.value.trim();
    const uploadedUrls = [];
    try {
      for (const data of pendingListingImageData) uploadedUrls.push(await uploadPhoto(data));
      const { error } = await client.rpc("create_marketplace_listing", {
        p_title: title,
        p_description: form.elements.description.value.trim(),
        p_price: priceValue === "" ? null : Number(priceValue),
        p_currency: form.elements.currency?.value || "USD",
        p_category: form.elements.category.value,
        p_location: form.elements.location.value.trim(),
        p_image_urls: uploadedUrls,
      });
      if (error) {
        for (const url of uploadedUrls) await removeStoredPhoto(url);
        showError("Couldn't publish your listing.", error);
        return;
      }
      form.reset();
      pendingListingImageData = [];
      renderListingPhotoPreview();
      document.querySelector("#listing-dialog").close();
      await loadMarketplace();
      renderMarketplacePage();
      showToast("Your listing is live on Marketplace.");
    } catch (error) {
      for (const url of uploadedUrls) await removeStoredPhoto(url);
      showError("Couldn't publish your listing.", error);
    }
  }

  async function handleMarketplaceAction(button) {
    const action = button.dataset.action;
    if (action === "marketplace-sign-in") { openAccountDialog(); return; }
    if (action === "listing-create") { openListingDialog(); return; }
    if (action === "listing-message") {
      const sellerId = button.dataset.sellerId;
      if (sellerId) void openMessageConversation(sellerId, marketplaceListings.find((item) => item.seller_id === sellerId)?.seller || null);
      return;
    }
    if (action === "listing-toggle") {
      const listing = marketplaceListings.find((item) => item.id === button.dataset.listingId);
      if (!listing) return;
      const nextStatus = listing.status === "sold" ? "active" : "sold";
      const { error } = await client.rpc("update_marketplace_listing_status", {
        p_listing_id: listing.id,
        p_status: nextStatus,
      });
      if (error) { showError("Couldn't update your listing.", error); return; }
      listing.status = nextStatus;
      renderMarketplacePage();
      showToast(nextStatus === "sold" ? "Marked as sold." : "Listing is available again.");
    }
  }

  // ---------- Dating ----------
  async function loadDating() {
    datingLoaded = true;
    if (!authUser) {
      datingProfile = null;
      datingCandidates = [];
      if (activeView === "dating") renderDatingPage();
      return;
    }
    const profileResult = await client.rpc("get_my_dating_profile");
    if (profileResult.error) showError("Couldn't load your dating profile.", profileResult.error);
    const row = Array.isArray(profileResult.data) ? profileResult.data[0] : profileResult.data;
    datingProfile = row || null;
    if (!datingRegion) datingRegion = profile?.state_location || profile?.home_location || datingProfile?.region || "";
    if (datingProfile?.is_active) await loadDatingCandidates();
    else datingCandidates = [];
    if (activeView === "dating") renderDatingPage();
  }

  async function loadDatingCandidates() {
    const { data, error } = await client.rpc("list_dating_candidates", { p_region: datingRegion.trim() || null });
    if (error) {
      showError("Couldn't load people near you.", error);
      datingCandidates = [];
      return;
    }
    datingCandidates = data || [];
  }

  function renderDatingPage() {
    const root = document.querySelector("#dating-page");
    if (!authUser) {
      root.innerHTML = `<div class="dating-heading"><div><p class="eyebrow">FIND SOMEONE NEAR YOU</p><h1>Dating</h1><p>Meet people around your region who are looking for someone too.</p></div></div><div class="empty-state"><div class="empty-icon">♡</div><strong>Sign in to join dating</strong>Create an account or sign in to set up your dating profile.<button class="primary-button" type="button" data-action="dating-sign-in">Sign in or create account</button></div>`;
      return;
    }
    const active = Boolean(datingProfile?.is_active);
    const profileForm = `
      <section class="dating-intro card">
        <h2>${active ? "Your dating profile" : "Join Gather Dating"}
        </h2>
        <p>${active ? "You're visible to other members looking for someone near your region. Update your details anytime." : "Turn on dating to be discovered by people around your region and to see who's nearby. Only members who have joined dating can see each other."}</p>
        <form id="dating-profile-form" class="dating-form">
          <div class="dating-form-row">
            <label>I am
              <select name="gender">
                <option value="woman" ${datingProfile?.gender === "woman" ? "selected" : ""}>A woman</option>
                <option value="man" ${datingProfile?.gender === "man" ? "selected" : ""}>A man</option>
                <option value="nonbinary" ${datingProfile?.gender === "nonbinary" ? "selected" : ""}>Non-binary</option>
                <option value="prefer_not_to_say" ${!datingProfile || datingProfile.gender === "prefer_not_to_say" ? "selected" : ""}>Prefer not to say</option>
              </select>
            </label>
            <label>Looking for
              <select name="seeking">
                <option value="everyone" ${!datingProfile || datingProfile.seeking === "everyone" ? "selected" : ""}>Everyone</option>
                <option value="women" ${datingProfile?.seeking === "women" ? "selected" : ""}>Women</option>
                <option value="men" ${datingProfile?.seeking === "men" ? "selected" : ""}>Men</option>
              </select>
            </label>
          </div>
          <div class="dating-form-row">
            <label>Minimum age<input name="age_min" type="number" min="18" max="120" value="${datingProfile?.age_min || 18}"></label>
            <label>Maximum age<input name="age_max" type="number" min="18" max="120" value="${datingProfile?.age_max || 99}"></label>
          </div>
          <label>Your region<input name="region" maxlength="100" placeholder="State, province, or region" value="${escapeHtml(datingRegion)}"></label>
          <label>About you and what you're looking for<textarea name="looking_for" maxlength="300" rows="3" placeholder="A little bit about you">${escapeHtml(datingProfile?.looking_for || "")}</textarea></label>
          <div class="dating-form-actions">
            <button class="primary-button" type="submit">${active ? "Save profile" : "Join dating"}</button>
            ${active ? `<button class="secondary-button" type="button" data-action="dating-leave">Leave dating</button>` : ""}
          </div>
        </form>
      </section>`;
    if (!active) {
      root.innerHTML = `<div class="dating-heading"><div><p class="eyebrow">FIND SOMEONE NEAR YOU</p><h1>Dating</h1><p>Meet people around your region who are looking for someone too.</p></div></div>${profileForm}`;
      return;
    }
    const query = datingRegion.trim().toLowerCase();
    const visible = datingCandidates.filter((person) => {
      if (datingMatchesOnly && !person.is_match) return false;
      if (!query) return true;
      return `${person.state_location || ""} ${person.home_location || ""}`.toLowerCase().includes(query);
    });
    const cards = visible.map((person) => {
      const tags = (person.interest_tags || []).map((tag) => `<span class="dating-tag ${(person.shared_interests || []).includes(tag) ? "shared" : ""}">${escapeHtml(tag)}</span>`).join("");
      return `<article class="dating-card card" data-dating-user-id="${escapeHtml(person.id)}">
        <div class="dating-card-top">${avatar(person.display_name, person.id, person.avatar_url)}<div><h2>${escapeHtml(person.display_name)}</h2><span class="dating-card-meta">${[person.age ? `${person.age} yrs` : "", person.home_location || "", person.state_location || ""].filter(Boolean).map(escapeHtml).join(" · ") || "Location not shared"}</span></div></div>
        ${person.looking_for ? `<p class="dating-card-bio">${escapeHtml(person.looking_for)}</p>` : ""}
        ${tags ? `<div class="dating-tags">${tags}</div>` : ""}
        <div class="dating-card-actions">
          ${person.is_match ? `<button class="primary-button" type="button" data-action="dating-message" data-user-id="${escapeHtml(person.id)}">Message</button>` : person.liked_by_me ? `<button class="secondary-button" type="button" data-action="dating-unlike" data-user-id="${escapeHtml(person.id)}">Liked · Undo</button>` : `<button class="primary-button" type="button" data-action="dating-like" data-user-id="${escapeHtml(person.id)}">♡ Like</button>`}
          <button class="secondary-button" type="button" data-action="dating-profile-add" data-user-id="${escapeHtml(person.id)}">${person.liked_me && !person.is_match ? "They liked you" : "Add friend"}</button>
        </div>
      </article>`;
    }).join("");
    const matchCount = datingCandidates.filter((person) => person.is_match).length;
    root.innerHTML = `
      <div class="dating-heading"><div><p class="eyebrow">FIND SOMEONE NEAR YOU</p><h1>Dating</h1><p>People around your region who are looking for someone.</p></div></div>
      ${matchCount ? `<div class="dating-match-banner">You have ${matchCount} ${matchCount === 1 ? "match" : "matches"} — say hello!</div>` : ""}
      ${profileForm}
      <h2 class="friends-section-title" style="margin-top:22px">People in ${datingRegion.trim() ? escapeHtml(datingRegion.trim()) : "your area"}</h2>
      <div class="marketplace-toolbar">
        <input id="dating-region-input" type="search" autocomplete="off" placeholder="Filter by region or city" aria-label="Filter by region or city" value="${escapeHtml(datingRegion)}">
        <button class="filter-button ${datingMatchesOnly ? "selected" : ""}" type="button" data-action="dating-filter-matches">Matches only</button>
        <button class="secondary-button" type="button" data-action="dating-refresh">Refresh</button>
      </div>
      ${visible.length ? `<div class="dating-grid">${cards}</div>` : `<div class="empty-state"><div class="empty-icon">♡</div><strong>No one to show yet</strong>${datingRegion.trim() ? "No dating members match your region and filters yet. Try a wider region or check back later." : "Add your region above to discover people near you."}</div>`}
    `;
    const regionInput = root.querySelector("#dating-region-input");
    if (regionInput) {
      regionInput.addEventListener("change", (event) => {
        datingRegion = event.target.value.trim();
        void loadDatingCandidates().then(renderDatingPage);
      });
    }
  }

  async function saveDatingProfile(event) {
    event.preventDefault();
    if (!authUser) return;
    const form = event.currentTarget;
    const region = form.elements.region.value.trim();
    const ageMin = Math.max(18, Number(form.elements.age_min.value) || 18);
    const ageMax = Math.max(ageMin, Number(form.elements.age_max.value) || 99);
    datingRegion = region;
    const { error } = await client.rpc("save_dating_profile", {
      p_is_active: true,
      p_seeking: form.elements.seeking.value,
      p_gender: form.elements.gender.value,
      p_looking_for: form.elements.looking_for.value.trim(),
      p_age_min: ageMin,
      p_age_max: ageMax,
      p_home_location: profile?.home_location || "",
      p_state_location: region,
    });
    if (error) {
      showError("Couldn't save your dating profile.", error);
      return;
    }
    datingProfile = { ...(datingProfile || {}), is_active: true, seeking: form.elements.seeking.value, gender: form.elements.gender.value, looking_for: form.elements.looking_for.value.trim(), age_min: ageMin, age_max: ageMax };
    await loadDatingCandidates();
    renderDatingPage();
    showToast("Your dating profile is live.");
  }

  async function handleDatingAction(button) {
    const action = button.dataset.action;
    if (action === "dating-sign-in") { openAccountDialog(); return; }
    if (action === "dating-leave") {
      if (!window.confirm("Leave dating? Your profile will be hidden from other members.")) return;
      const { error } = await client.rpc("save_dating_profile", {
        p_is_active: false,
        p_seeking: datingProfile?.seeking || "everyone",
        p_gender: datingProfile?.gender || "prefer_not_to_say",
        p_looking_for: datingProfile?.looking_for || "",
        p_age_min: datingProfile?.age_min || 18,
        p_age_max: datingProfile?.age_max || 99,
        p_home_location: profile?.home_location || "",
        p_state_location: datingRegion,
      });
      if (error) { showError("Couldn't update your dating profile.", error); return; }
      datingProfile = datingProfile ? { ...datingProfile, is_active: false } : null;
      datingCandidates = [];
      renderDatingPage();
      showToast("You left dating.");
      return;
    }
    if (action === "dating-filter-matches") {
      datingMatchesOnly = !datingMatchesOnly;
      renderDatingPage();
      return;
    }
    if (action === "dating-refresh") {
      await loadDatingCandidates();
      renderDatingPage();
      return;
    }
    if (action === "dating-message") {
      const person = datingCandidates.find((item) => item.id === button.dataset.userId);
      void openMessageConversation(button.dataset.userId, person ? { id: person.id, display_name: person.display_name, avatar_url: person.avatar_url } : null);
      return;
    }
    if (action === "dating-profile-add") {
      const person = datingCandidates.find((item) => item.id === button.dataset.userId);
      if (person) void handleFriendAction({ dataset: { action: "friend-add", userId: person.id } });
      return;
    }
    if (action === "dating-like") {
      const { data, error } = await client.rpc("like_dating_candidate", { p_user_id: button.dataset.userId });
      if (error) { showError("Couldn't like this person.", error); return; }
      const person = datingCandidates.find((item) => item.id === button.dataset.userId);
      if (person) { person.liked_by_me = true; person.is_match = Boolean(data); }
      renderDatingPage();
      showToast(data ? "It's a match! You can message each other now." : "Like sent.");
      return;
    }
    if (action === "dating-unlike") {
      const { error } = await client.rpc("unlike_dating_candidate", { p_user_id: button.dataset.userId });
      if (error) { showError("Couldn't undo that like.", error); return; }
      const person = datingCandidates.find((item) => item.id === button.dataset.userId);
      if (person) { person.liked_by_me = false; person.is_match = false; }
      renderDatingPage();
    }
  }

  // ---------- Notifications ----------
  function relativeNotificationTime(value) {
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return "";
    const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
    return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function renderNotificationBadge() {
    const unreadCount = authUser ? notifications.filter((item) => !item.read_at).length : 0;
    const showBadges = window.GatherSettings.get("showBadges");
    const visible = unreadCount > 0 && showBadges;
    const label = unreadCount > 99 ? "99+" : String(unreadCount);
    for (const id of ["#notifications-count", "#mobile-notifications-count"]) {
      const element = document.querySelector(id);
      if (!element) continue;
      element.textContent = label;
      element.hidden = !visible;
    }
    const badge = document.querySelector("#notifications-unread-badge");
    if (badge) badge.hidden = !visible;
    document.querySelector("#notifications-button")?.setAttribute(
      "aria-label",
      unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications",
    );
  }

  async function loadNotifications({ markRead = false } = {}) {
    if (!authUser) {
      notifications = [];
      notificationsLoaded = true;
      renderNotificationBadge();
      if (activeView === "notifications") renderNotificationsPage();
      return;
    }
    const { data, error } = await client.rpc("list_gather_notifications", { p_limit: 50 });
    if (error) {
      console.warn("Couldn't load notifications.", error);
      return;
    }
    notifications = data || [];
    notificationsLoaded = true;
    renderNotificationBadge();
    if (activeView === "notifications") {
      renderNotificationsPage();
      if (markRead && notifications.some((item) => !item.read_at)) {
        const ids = notifications.filter((item) => !item.read_at).map((item) => item.id);
        notifications.forEach((item) => { if (!item.read_at) item.read_at = new Date().toISOString(); });
        renderNotificationBadge();
        renderNotificationsPage();
        window.clearTimeout(notificationMarkTimer);
        notificationMarkTimer = window.setTimeout(() => {
          void client.rpc("mark_gather_notifications_read", { p_ids: ids });
        }, 900);
      }
    }
  }

  function notificationIcon(kind) {
    return { like: "♥", comment: "▱", friend_request: "♟", friend_accept: "♟", message: "▤", story: "✿" }[kind] || "♧";
  }

  function renderNotificationsPage() {
    const root = document.querySelector("#notifications-page");
    if (!authUser) {
      root.innerHTML = `<div class="notifications-heading"><div><p class="eyebrow">STAY IN THE LOOP</p><h1>Notifications</h1><p>Likes, comments, friend requests and messages show up here in real time.</p></div></div><div class="empty-state"><div class="empty-icon">♧</div><strong>Sign in to see notifications</strong>Create an account or sign in to get notified when people interact with you.<button class="primary-button" type="button" data-action="notifications-sign-in">Sign in or create account</button></div>`;
      return;
    }
    const rows = notifications.map((item) => {
      const actorName = item.actor_name || "Someone";
      const kindText = item.kind === "like" ? "liked your post"
        : item.kind === "comment" ? `commented: “${item.body || ""}”`
        : item.kind === "friend_request" ? "sent you a friend request"
        : item.kind === "friend_accept" ? "accepted your friend request"
        : item.kind === "message" ? `sent you a message: “${item.body || ""}”`
        : item.kind === "story" ? "shared a new story"
        : item.body || "interacted with you";
      const linkable = item.kind === "message" || item.kind === "friend_request" || item.kind === "friend_accept" || item.link_post_id;
      const attrs = linkable
        ? `type="button" class="notification-row ${item.read_at ? "" : "unread"}" data-notification-id="${escapeHtml(item.id)}" data-notification-kind="${escapeHtml(item.kind)}" data-link-post-id="${escapeHtml(item.link_post_id || "")}" data-link-user-id="${escapeHtml(item.link_user_id || item.actor_id || "")}"`
        : `class="notification-row ${item.read_at ? "" : "unread"}"`;
      return `<${linkable ? "button" : "div"} ${attrs}>
        <span class="notification-icon kind-${escapeHtml(item.kind)}" aria-hidden="true">${notificationIcon(item.kind)}</span>
        ${avatar(actorName, item.actor_id, item.actor_avatar_url)}
        <span class="notification-copy"><strong>${escapeHtml(actorName)}</strong><span>${escapeHtml(kindText)}</span><small>${escapeHtml(relativeNotificationTime(item.created_at))}</small></span>
        ${item.read_at ? "" : `<span class="notification-dot-unread" aria-label="Unread"></span>`}
      </${linkable ? "button" : "div"}>`;
    }).join("");
    root.innerHTML = `
      <div class="notifications-heading">
        <div><p class="eyebrow">STAY IN THE LOOP</p><h1>Notifications</h1><p>Likes, comments, friend requests and messages show up here in real time.</p></div>
        ${notifications.length ? `<button class="secondary-button" type="button" data-action="notifications-refresh">Refresh</button>` : ""}
      </div>
      ${notifications.length ? `<div class="notifications-list" aria-live="polite">${rows}</div>` : `<div class="notifications-empty"><div class="empty-icon">♧</div><strong>You're all caught up</strong><p>When someone likes your post, comments, adds you as a friend or messages you, it will appear here instantly.</p></div>`}
    `;
  }

  async function openNotification(button) {
    const kind = button.dataset.notificationKind;
    const userId = button.dataset.linkUserId;
    const postId = button.dataset.linkPostId;
    if (kind === "message" && userId) {
      const item = notifications.find((entry) => entry.id === button.dataset.notificationId);
      const person = { id: userId, display_name: item?.actor_name || "Gather member", avatar_url: item?.actor_avatar_url || "" };
      await openMessageConversation(userId, person);
      return;
    }
    if (kind === "friend_request" || kind === "friend_accept") {
      navigateTo("friends");
      await loadFriends();
      renderFeed();
      return;
    }
    if (postId) {
      pendingSharedPostId = postId;
      navigateTo("feed");
      return;
    }
    if (userId) void openMemberProfile(userId);
  }

  async function loadProfilePosts(profileId) {
    if (!authUser || !profileId) {
      profilePosts = [];
      if (activeView === "profile") renderFeed();
      return;
    }
    const userId = authUser.id;
    try {
      const { data, error } = await client.from("posts")
        .select("id")
        .eq("author_id", profileId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (authUser?.id !== userId ||
        (viewedProfileUserId && viewedProfileUserId !== profileId)) return;
      const profilePostIds = new Set((data || []).map((post) => post.id));
      profilePosts = posts.filter((post) => profilePostIds.has(post.id));
      if (activeView === "profile") renderFeed();
    } catch (error) {
      showError("Couldn't load this profile's posts.", error);
      profilePosts = [];
      if (activeView === "profile") renderFeed();
    }
  }

  function renderProfilePage() {
    const profileId = viewedProfileUserId || authUser?.id || null;
    const profileData = viewedProfileUserId && viewedProfileUserId !== authUser?.id ? viewedProfile : profile;
    const isOwnProfile = Boolean(authUser && profileId === authUser.id);
    const showEditButton = isOwnProfile || (!authUser && !viewedProfileUserId);
    const name = profileData?.display_name || displayName();
    const ownPosts = authUser && profileId
      ? (profilePosts.length
        ? profilePosts.filter(isActivePost)
        : posts.filter((post) => post.author_id === profileId && isActivePost(post)))
      : [];
    const birthMonthDay = profileData?.birth_month && profileData?.birth_day
      ? new Date(2000, profileData.birth_month - 1, profileData.birth_day)
        .toLocaleDateString(undefined, { month: "long", day: "numeric" })
      : "";
    const formattedBirthday = [birthMonthDay, profileData?.birth_year].filter(Boolean).join(", ");
    document.querySelector("#profile-details").innerHTML = `
      <div class="profile-overview">
        ${avatar(name, profileId, profileData?.avatar_url, "profile-page-avatar")}
        <div class="profile-name-block">
          <h2>${escapeHtml(name)}</h2>
          <p>${ownPosts.length} ${ownPosts.length === 1 ? "post" : "posts"}</p>
        </div>
        ${showEditButton ? `<button id="profile-page-edit" class="primary-button" type="button" data-action="edit-profile">${authUser ? "Edit profile" : "Sign in to edit"}</button>` : `<div class="profile-overview-actions"><button class="secondary-button" type="button" data-action="message-member" data-message-user-id="${escapeHtml(profileId)}">Message</button>${friendActionButton(profileId, friendStateFor(profileId))}</div>`}
      </div>
      ${profileData?.bio ? `<p class="profile-bio">${escapeHtml(profileData.bio)}</p>` : ""}
    `;
    const coverUrl = safeImageUrl(profileData?.cover_url);
    document.querySelector(".profile-cover").style.backgroundImage = coverUrl
      ? `linear-gradient(#0001,#0001), url("${coverUrl}")`
      : "";
    const details = [];
    if (profileData?.home_location) details.push(`<div class="profile-info-row"><span aria-hidden="true">⌂</span><p><strong>Home</strong>${escapeHtml(profileData.home_location)}</p></div>`);
    if (profileData?.state_location) details.push(`<div class="profile-info-row"><span aria-hidden="true">⌖</span><p><strong>State / region</strong>${escapeHtml(profileData.state_location)}</p></div>`);
    if (formattedBirthday) details.push(`<div class="profile-info-row"><span aria-hidden="true">♡</span><p><strong>Birthday</strong>${escapeHtml(formattedBirthday)}</p></div>`);
    document.querySelector("#profile-about").innerHTML = `
      <h2>About</h2>
      ${details.join("")}
      ${details.length ? "" : `<p class="profile-about-empty">${isOwnProfile ? "Add profile details to share a little about yourself." : "No public profile details to show."}</p>`}
    `;
    document.querySelector("#profile-post-count").textContent = `${ownPosts.length} ${ownPosts.length === 1 ? "post" : "posts"}`;
    document.querySelector("#profile-posts").innerHTML = ownPosts.length
      ? ownPosts.map((post) => renderPost(post)).join("")
      : `<div class="empty-state"><div class="empty-icon">✿</div><strong>No posts yet</strong>Your shared moments will show up here.</div>`;
  }

  function renderCommunities() {
    const root = document.querySelector("#communities-page");
    if (!authUser) {
      root.innerHTML = `<div class="communities-heading"><div><p class="eyebrow">FIND YOUR PEOPLE</p><h1>Pages &amp; groups</h1><p>Discover communities or create one for your people.</p></div></div><div class="empty-state"><div class="empty-icon">♧</div><strong>Sign in to explore communities</strong>Create an account or sign in to follow Pages and join Groups.<button class="primary-button" type="button" data-action="community-sign-in">Sign in or create account</button></div>`;
      return;
    }

    const community = communities.find((item) => item.id === activeCommunityId);
    if (activeCommunityId && !community) activeCommunityId = null;
    if (community) {
      const isCreator = community.creator_id === authUser.id;
      const isMember = communityMemberIds.has(community.id);
      const role = community.my_role && community.my_role !== "creator" ? community.my_role : "";
      const canEdit = isCreator || role === "admin";
      const actionLabel = community.kind === "page" ? (isMember ? "Following" : "Follow Page") : (isMember ? "Joined" : "Join Group");
      const roleManager = activeCommunityRolesOpen && isCreator
        ? `<section class="community-role-manager"><h2>Manage access</h2><p>Choose admins${community.kind === "group" ? " and moderators" : ""} from this community's ${community.kind === "page" ? "followers" : "members"}.</p>
          ${communityRoleCandidates.length ? communityRoleCandidates.map((candidate) => `
            <div class="community-role-row" data-member-id="${escapeHtml(candidate.user_id)}">
              <div><strong>${escapeHtml(candidate.display_name)}</strong><small>${candidate.role ? candidate.role[0].toUpperCase() + candidate.role.slice(1) : "Member"}</small></div>
              <select class="community-role-select" aria-label="Role for ${escapeHtml(candidate.display_name)}">
                <option value="none" ${!candidate.role ? "selected" : ""}>Member</option>
                <option value="admin" ${candidate.role === "admin" ? "selected" : ""}>Admin</option>
                ${community.kind === "group" ? `<option value="moderator" ${candidate.role === "moderator" ? "selected" : ""}>Moderator</option>` : ""}
              </select>
              <button class="secondary-button" type="button" data-action="save-community-role" data-community-id="${escapeHtml(community.id)}" data-member-id="${escapeHtml(candidate.user_id)}">Save</button>
            </div>
          `).join("") : `<p class="community-about-empty">People who follow or join this community will appear here.</p>`}
        </section>`
        : "";
      root.innerHTML = `
        <button class="text-button community-back" type="button" data-action="back-communities">← All Pages &amp; groups</button>
        <section class="community-detail card">
          <div class="community-cover ${community.kind === "group" ? "group-cover" : ""}"><span>${community.kind === "page" ? "▣" : "♧"}</span></div>
          <div class="community-detail-body">
            <div class="community-detail-heading">
              <div><span class="community-kind">${community.kind === "page" ? "PAGE" : "GROUP"}</span><h1>${escapeHtml(community.name)}</h1></div>
              <div class="community-detail-actions">
                ${isCreator ? `<button class="secondary-button" type="button" data-action="manage-community-roles" data-community-id="${escapeHtml(community.id)}">${activeCommunityRolesOpen ? "Close role manager" : "Manage roles"}</button>` : role ? `<span class="community-role-badge">${role[0].toUpperCase() + role.slice(1)}</span>` : ""}
                ${canEdit ? `<button class="secondary-button" type="button" data-action="edit-community" data-community-id="${escapeHtml(community.id)}">Edit details</button>` : ""}
                ${!isCreator ? `<button class="primary-button" type="button" data-action="toggle-membership" data-community-id="${escapeHtml(community.id)}">${actionLabel}</button>` : ""}
              </div>
            </div>
            <p class="community-description">${escapeHtml(community.description || "A new place for people to connect.")}</p>
            <p class="community-member-count">${community.member_count} ${community.kind === "page" ? "followers" : "members"} · Open to Gather members</p>
          </div>
        </section>
        ${roleManager}
      `;
      return;
    }

    const visible = communities.filter((item) => communityFilter === "all" || item.kind === communityFilter);
    const cards = visible.map((item) => {
      const isCreator = item.creator_id === authUser.id;
      const isMember = communityMemberIds.has(item.id);
      const role = item.my_role && item.my_role !== "creator" ? item.my_role : "";
      const actionLabel = item.kind === "page" ? (isMember ? "Following" : "Follow") : (isMember ? "Joined" : "Join");
      return `<article class="community-card card" data-community-id="${escapeHtml(item.id)}">
        <span class="community-icon ${item.kind === "group" ? "group-icon" : ""}" aria-hidden="true">${item.kind === "page" ? "▣" : "♧"}</span>
        <span class="community-kind">${item.kind === "page" ? "PAGE" : "GROUP"}</span>
        <h2>${escapeHtml(item.name)}</h2>
        <p class="community-card-description">${escapeHtml(item.description || "A new place for people to connect.")}</p>
        <p class="community-member-count">${item.member_count} ${item.kind === "page" ? "followers" : "members"}</p>
        <div class="community-card-actions">
          <button class="secondary-button" type="button" data-action="open-community" data-community-id="${escapeHtml(item.id)}">View</button>
          ${isCreator ? `<span class="community-owner-label">Created by you</span>` : `<button class="primary-button" type="button" data-action="toggle-membership" data-community-id="${escapeHtml(item.id)}">${actionLabel}</button>${role ? `<span class="community-role-badge">${role[0].toUpperCase() + role.slice(1)}</span>` : ""}`}
        </div>
      </article>`;
    }).join("");
    root.innerHTML = `
      <div class="communities-heading">
        <div><p class="eyebrow">FIND YOUR PEOPLE</p><h1>Pages &amp; groups</h1><p>Follow a Page or join an open Group to connect around what you love.</p></div>
        <div class="community-create-actions"><button class="secondary-button" type="button" data-action="create-community" data-kind="page">＋ Create Page</button><button class="primary-button" type="button" data-action="create-community" data-kind="group">＋ Create Group</button></div>
      </div>
      <div class="community-filters" role="group" aria-label="Filter communities">
        <button class="${communityFilter === "all" ? "selected" : ""}" type="button" data-action="filter-communities" data-kind="all">All</button>
        <button class="${communityFilter === "page" ? "selected" : ""}" type="button" data-action="filter-communities" data-kind="page">Pages</button>
        <button class="${communityFilter === "group" ? "selected" : ""}" type="button" data-action="filter-communities" data-kind="group">Groups</button>
      </div>
      ${visible.length ? `<div class="community-grid">${cards}</div>` : `<div class="empty-state"><div class="empty-icon">♧</div><strong>No ${communityFilter === "all" ? "communities" : `${communityFilter === "page" ? "Pages" : "Groups"}`} yet</strong>Create the first one and invite your people to join.</div>`}
    `;
  }

  async function loadStories() {
    if (!authUser) {
      stories = [];
      renderStories();
      return true;
    }
    const userId = authUser.id;
    try {
      const { data, error } = await client.from("stories")
        .select("id, user_id, media_path, media_type, caption, created_at, expires_at, profiles!stories_user_id_fkey(display_name, avatar_url)")
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: true });
      if (error) throw error;
      if (authUser?.id !== userId) return false;
      stories = await Promise.all((data || []).map(async (story) => {
        const remainingSeconds = Math.floor((Date.parse(story.expires_at) - Date.now()) / 1000);
        if (remainingSeconds <= 0) return null;
        const { data: signedUrl, error: signedUrlError } = await client.storage
          .from("gather-stories").createSignedUrl(story.media_path, remainingSeconds);
        if (signedUrlError) throw signedUrlError;
        return {
          ...story,
          media_url: signedUrl.signedUrl,
          display_name: story.profiles?.display_name || "Gather member",
          avatar_url: story.profiles?.avatar_url || "",
        };
      }));
      stories = stories.filter(Boolean);
      renderStories();
      if (document.querySelector("#story-viewer-dialog").open) renderStoryViewer();
      return true;
    } catch (error) {
      showError("Couldn't load stories.", error);
      return false;
    }
  }

  async function loadFeed() {
    if (!authUser) {
      posts = [];
      renderFeed();
      return;
    }
    const userId = authUser.id;
    try {
      const postQuery = client.from("posts").select(
        "id, author_id, content, image_url, image_urls, media_type, repost_of, deleted_at, archived_at, created_at, profiles!posts_author_id_fkey(display_name, avatar_url)",
      ).order("created_at", { ascending: false });
      const [postResult, likesResult, savesResult] = await Promise.all([
        postQuery,
        client.from("post_likes").select("post_id, user_id"),
        client.from("post_saves").select("post_id").eq("user_id", authUser.id),
      ]);
      const failure = postResult.error || likesResult.error || savesResult.error;
      if (failure) {
        showError("Couldn't load the shared feed.", failure);
        return;
      }
      if (authUser?.id !== userId) return;
      const postIds = postResult.data.map((post) => post.id);
      const sourceIds = [...new Set(postResult.data.map((post) => post.repost_of).filter(Boolean))];
      const [commentsResult, sourceResult] = await Promise.all([
        postIds.length
          ? client.from("comments")
            .select("id, post_id, author_id, content, parent_comment_id, created_at, profiles!comments_author_id_fkey(display_name, avatar_url)")
            .in("post_id", postIds).order("created_at", { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        sourceIds.length
          ? client.from("posts")
            .select("id, author_id, created_at, profiles!posts_author_id_fkey(display_name, avatar_url)")
            .in("id", sourceIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const relatedFailure = commentsResult.error || sourceResult.error;
      if (relatedFailure) {
        showError("Couldn't load comments or repost details.", relatedFailure);
        return;
      }
      if (authUser?.id !== userId) return;

      const commentIds = (commentsResult.data || []).map((comment) => comment.id);
      const reactionsResult = commentIds.length
        ? await client.from("comment_reactions").select("comment_id, user_id, emoji").in("comment_id", commentIds)
        : { data: [], error: null };
      if (authUser?.id !== userId) return;
      const reactionsByComment = new Map();
      (reactionsResult.data || []).forEach((reaction) => {
        if (!reactionsByComment.has(reaction.comment_id)) reactionsByComment.set(reaction.comment_id, []);
        reactionsByComment.get(reaction.comment_id).push(reaction);
      });

      const commentsById = new Map((commentsResult.data || []).map((comment) => [comment.id, { ...comment, reactions: reactionsByComment.get(comment.id) || [], replies: [] }]));
      const commentsByPost = new Map();
      commentsById.forEach((comment) => {
        const parent = comment.parent_comment_id && commentsById.get(comment.parent_comment_id);
        if (parent && parent.post_id === comment.post_id) {
          parent.replies.push(comment);
        } else {
          if (!commentsByPost.has(comment.post_id)) commentsByPost.set(comment.post_id, []);
          commentsByPost.get(comment.post_id).push(comment);
        }
      });
      const sourceById = new Map((sourceResult.data || []).map((source) => [source.id, source]));
      const repostCounts = new Map();
      const repostedByMe = new Set();
      postResult.data.forEach((post) => {
        if (!post.repost_of || !isActivePost(post)) return;
        repostCounts.set(post.repost_of, (repostCounts.get(post.repost_of) || 0) + 1);
        if (post.author_id === userId) repostedByMe.add(post.repost_of);
      });
      const likedByMe = new Set(likesResult.data.filter((like) => like.user_id === authUser.id).map((like) => like.post_id));
      const likesByPost = new Map();
      likesResult.data.forEach((like) => likesByPost.set(like.post_id, (likesByPost.get(like.post_id) || 0) + 1));
      const savedByMe = new Set(savesResult.data.map((save) => save.post_id));
      posts = postResult.data.map((post) => {
        const source = post.repost_of ? sourceById.get(post.repost_of) : null;
        const sourceId = post.repost_of || post.id;
        const comments = commentsByPost.get(post.id) || [];
        return {
          id: post.id,
          author_id: post.author_id,
          author_name: post.profiles?.display_name || "Gather member",
          author_avatar_url: post.profiles?.avatar_url || "",
          original_author_id: source?.author_id || post.author_id,
          original_author_name: source?.profiles?.display_name || post.profiles?.display_name || "Gather member",
          original_author_avatar_url: source?.profiles?.avatar_url || post.profiles?.avatar_url || "",
          original_created_at: source?.created_at || post.created_at,
          content: post.content,
          image_url: post.image_url,
          image_urls: post.image_urls || [],
          media_type: post.media_type || "image",
          created_at: post.created_at,
          repost_of: post.repost_of,
          deleted_at: post.deleted_at,
          archived_at: post.archived_at,
          repost_count: repostCounts.get(sourceId) || 0,
          reposted_by_me: repostedByMe.has(sourceId),
          comments,
          comment_count: totalCommentCount(comments),
          likes: Array(likesByPost.get(post.id) || 0).fill(null),
          liked: likedByMe.has(post.id),
          saved: savedByMe.has(post.id),
        };
      });
      renderFeed();
      if (activeView === "profile") {
        const profileId = viewedProfileUserId || authUser.id;
        void loadProfilePosts(profileId);
      }
    } catch (error) {
      showError("Couldn't load the shared feed.", error);
    }
  }

  async function loadCommunities() {
    if (!authUser) {
      communities = [];
      communityMemberIds = new Set();
      communityRoleCandidates = [];
      if (activeView === "communities") renderCommunities();
      return;
    }
    const userId = authUser.id;
    try {
      const { data, error } = await client.rpc("list_gather_communities");
      if (error) {
        showError("Couldn't load Pages and Groups.", error);
        return;
      }
      if (authUser?.id !== userId) return;
      communities = data || [];
      communityMemberIds = new Set(communities.filter((item) => item.is_member).map((item) => item.id));
      if (activeView === "communities") renderCommunities();
    } catch (error) {
      showError("Couldn't load Pages and Groups.", error);
    }
  }

  async function loadCommunityRoleCandidates(communityId) {
    try {
      const { data, error } = await client.rpc("list_community_role_candidates", {
        p_community_id: communityId,
      });
      if (error) {
        showError("Couldn't load community roles.", error);
        return false;
      }
      if (activeCommunityId !== communityId) return false;
      communityRoleCandidates = data || [];
      return true;
    } catch (error) {
      showError("Couldn't load community roles.", error);
      return false;
    }
  }

  function handleRealtimePostChange(payload) {
    void loadFeed();
    if (payload.eventType !== "INSERT" || payload.new?.author_id === authUser?.id ||
        !window.GatherSettings.get("browserAlerts") || typeof window.Notification === "undefined" ||
        window.Notification.permission !== "granted") return;
    if (document.visibilityState === "hidden") {
      try {
        new window.Notification("A new post on Gather", { body: "Someone shared a new moment." });
      } catch (error) {
        showError("Couldn't show a browser notification.", error);
      }
    } else {
      showToast("A new post was shared on Gather.");
    }
  }

  async function syncSession(session) {
    const revision = ++sessionSyncRevision;
    const previousUserId = authUser?.id;
    const profileToRestore = window.sessionStorage.getItem(profileViewKey);
    if (realtimeChannel) {
      const previousChannel = realtimeChannel;
      realtimeChannel = null;
      try {
        await client.removeChannel(previousChannel);
      } catch (error) {
        showError("Couldn't close the previous live connection.", error);
      }
    }
    authUser = session?.user || null;
    if (previousUserId !== authUser?.id) {
      const storyViewer = document.querySelector("#story-viewer-dialog");
      if (storyViewer.open) storyViewer.close();
      messages = [];
      stories = [];
      messageContacts = new Map();
      activeMessageUserId = null;
      messageRecipientResults = [];
      messageSearchOpen = false;
      friends = [];
      friendQuery = "";
      friendSearchResults = [];
      marketplaceListings = [];
      marketplaceLoaded = false;
      datingProfile = null;
      datingCandidates = [];
      datingRegion = "";
      datingLoaded = false;
      datingMatchesOnly = false;
      notifications = [];
      notificationsLoaded = false;
      if (!authUser) {
        if (activeView === "messages") activeView = "feed";
        if (["friends", "dating", "marketplace", "search"].includes(activeView)) activeView = "feed";
      }
      viewHistory.length = 0;
    }
    profile = null;
    privateProfile = null;
    viewedProfileUserId = null;
    viewedProfile = null;
    profilePosts = [];
    activeCommunityRolesOpen = false;
    communityRoleCandidates = [];
    if (authUser) {
      try {
        profile = await loadProfileData(authUser.id);
        const privateResult = await client.from("private_profiles")
          .select("date_of_birth, birthday_month_day_public, birthday_year_public")
          .eq("user_id", authUser.id).maybeSingle();
        if (privateResult.error) {
          showError("Couldn't load your private profile details.", privateResult.error);
        } else {
          privateProfile = privateResult.data;
        }
        if (privateProfile?.date_of_birth) {
          const birthDate = new Date(privateProfile.date_of_birth);
          const age = Math.floor((Date.now() - birthDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
          window.GatherNews?.setUserAgeGroup(age >= 18 ? "adult" : "minor");
        } else {
          window.GatherNews?.setUserAgeGroup("adult");
        }
      } catch (error) {
        showError("Couldn't load your profile.", error);
      }
    }
    if (authUser && profileToRestore) {
      if (profileToRestore === authUser.id) {
        viewedProfileUserId = authUser.id;
        viewedProfile = profile;
        activeView = "profile";
      } else {
        try {
          const data = await loadProfileData(profileToRestore);
          if (data) {
            viewedProfileUserId = profileToRestore;
            viewedProfile = data;
            activeView = "profile";
          } else {
            activeView = "feed";
            window.sessionStorage.removeItem(profileViewKey);
          }
        } catch (error) {
          showError("Couldn't restore this profile view.", error);
          activeView = "feed";
          window.sessionStorage.removeItem(profileViewKey);
        }
      }
    } else if (!authUser && profileToRestore) {
      activeView = "feed";
      window.sessionStorage.removeItem(profileViewKey);
    }
    if (revision !== sessionSyncRevision) return;
    updateIdentity();
    if (authUser) {
      const refreshFeed = () => { void loadFeed(); };
      realtimeChannel = client.channel("gather-shared-feed")
        .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, refreshFeed)
        .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, handleRealtimePostChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "comments" }, refreshFeed)
        .on("postgres_changes", { event: "*", schema: "public", table: "post_likes" }, refreshFeed)
        .on("postgres_changes", { event: "*", schema: "public", table: "post_saves" }, refreshFeed)
        .on("postgres_changes", { event: "*", schema: "public", table: "comment_reactions" }, () => { if (activeView === "feed" || activeView === "profile" || activeView === "saved") void loadFeed(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "communities" }, () => { void loadCommunities(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "community_members" }, () => { void loadCommunities(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "community_roles" }, () => { void loadCommunities(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => { void refreshMessages(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => { void loadStories(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, () => { void loadFriends(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "marketplace_listings" }, () => { void loadMarketplace(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "dating_likes" }, () => { if (activeView === "dating") void loadDatingCandidates().then(renderDatingPage); })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${authUser.id}` }, (payload) => {
          const incoming = payload.new;
          if (!incoming || incoming.user_id !== authUser?.id) return;
          if (notifications.some((item) => item.id === incoming.id)) return;
          notifications = [{ ...incoming, actor_name: null, actor_avatar_url: null }, ...notifications];
          notificationsLoaded = true;
          renderNotificationBadge();
          if (activeView === "notifications") { void loadNotifications({ markRead: true }); renderNotificationsPage(); }
          else if (incoming.actor_id !== authUser.id) {
            const message = incoming.kind === "like" ? "Someone liked your post."
              : incoming.kind === "comment" ? "Someone commented on your post."
              : incoming.kind === "friend_request" ? "You have a new friend request."
              : incoming.kind === "friend_accept" ? "Someone accepted your friend request."
              : incoming.kind === "message" ? "You have a new message."
              : incoming.kind === "story" ? "Someone shared a new story."
              : "You have a new notification.";
            showToast(message);
          }
          void loadNotifications();
          if (incoming.kind === "friend_request" || incoming.kind === "friend_accept") void loadFriends();
          if (incoming.kind === "message") void loadMessages();
        })
        .subscribe((status) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            showToast("Live updates couldn't connect. Refresh to see the latest posts.");
          }
        });
    }
    await loadFeed();
    await loadStories();
    await loadCommunities();
    await loadMessages();
    if (authUser) {
      await loadFriends();
      await loadMarketplace();
      await loadNotifications({ markRead: activeView === "notifications" });
      if (activeView === "dating") await loadDating();
    }
  }

  async function imageToDataUrl(file) {
    if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    try {
      image.src = objectUrl;
      await image.decode();
      const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function uploadPhoto(dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const path = `${authUser.id}/${crypto.randomUUID()}.jpg`;
    const { error } = await client.storage.from("post-photos").upload(path, blob, {
      contentType: "image/jpeg", cacheControl: "3600", upsert: false,
    });
    if (error) throw error;
    return client.storage.from("post-photos").getPublicUrl(path).data.publicUrl;
  }

  async function uploadVideo(file) {
    const extension = file.type === "video/webm" ? "webm" : "mp4";
    const path = `${authUser.id}/${crypto.randomUUID()}.${extension}`;
    const { error } = await client.storage.from("post-photos").upload(path, file, {
      contentType: file.type, cacheControl: "3600", upsert: false,
    });
    if (error) throw error;
    return client.storage.from("post-photos").getPublicUrl(path).data.publicUrl;
  }

  async function uploadStoryMedia(file) {
    let mediaType;
    let body;
    let contentType;
    let extension;
    if (file.type.startsWith("video/")) {
      await window.GatherMedia.validateVideoFile(file);
      mediaType = "video";
      body = file;
      contentType = file.type;
      extension = file.type === "video/webm" ? "webm" : "mp4";
    } else {
      mediaType = "image";
      const dataUrl = await imageToDataUrl(file);
      body = await (await fetch(dataUrl)).blob();
      contentType = "image/jpeg";
      extension = "jpg";
    }
    const path = `${authUser.id}/${crypto.randomUUID()}.${extension}`;
    const { error } = await client.storage.from("gather-stories").upload(path, body, {
      contentType, cacheControl: "3600", upsert: false,
    });
    if (error) throw error;
    return { path, mediaType };
  }

  async function removeStoredStoryMedia(path) {
    if (!path) return;
    const { error } = await client.storage.from("gather-stories").remove([path]);
    if (error) throw error;
  }

  async function removeStoredPhoto(imageUrl) {
    const prefix = `${config.url.replace(/\/$/, "")}/storage/v1/object/public/post-photos/`;
    if (!imageUrl || !imageUrl.startsWith(prefix)) return;
    const path = decodeURIComponent(imageUrl.slice(prefix.length));
    const { error } = await client.storage.from("post-photos").remove([path]);
    if (error) {
      console.warn("Could not remove the old Gather media.", error);
      showToast("The post changed, but its old media couldn't be cleaned up.");
    }
  }

  function expandComposer() {
    if (!authUser) {
      openAccountDialog();
      showToast("Sign in or create an account to post.");
      return false;
    }
    document.querySelector(".composer").classList.add("expanded");
    document.querySelector("#post-text").focus();
    return true;
  }

  function showAuthMode(mode) {
    const signup = mode === "signup";
    document.querySelector("#signup-form").hidden = !signup;
    document.querySelector("#signin-form").hidden = signup;
    document.querySelector("#auth-heading").textContent = signup ? "Welcome to Gather" : "Welcome back";
    document.querySelector(".dialog-description").textContent = signup ? "Create an account to make this space yours." : "Sign in to pick up where you left off.";
    document.querySelectorAll(".auth-tab").forEach((tab) => tab.classList.toggle("selected", tab.dataset.authMode === mode));
  }

  function openAccountDialog() {
    const signedIn = Boolean(authUser);
    document.querySelector("#auth-view").hidden = signedIn;
    document.querySelector("#profile-view").hidden = !signedIn;
    if (signedIn) {
      const form = document.querySelector("#profile-form");
      form.elements.name.value = profile?.display_name || displayName();
      form.elements.email.value = authUser.email || "";
      form.elements.bio.value = profile?.bio || "";
      form.elements.home_location.value = profile?.home_location || "";
      form.elements.state_location.value = profile?.state_location || "";
      form.elements.country.value = profile?.country || "";
      form.elements.date_of_birth.value = privateProfile?.date_of_birth || "";
      form.elements.bio_public.checked = profile?.bio_public !== false;
      form.elements.home_location_public.checked = profile?.home_location_public !== false;
      form.elements.state_location_public.checked = profile?.state_location_public !== false;
      form.elements.birthday_month_day_public.checked = privateProfile?.birthday_month_day_public === true;
      form.elements.birthday_year_public.checked = privateProfile?.birthday_year_public === true;
      form.elements.date_of_birth.max = new Date().toISOString().slice(0, 10);
      pendingProfileImageData = "";
      pendingCoverImageData = "";
      removeProfileImage = false;
      removeCoverPhoto = false;
      document.querySelector("#profile-picture-input").value = "";
      document.querySelector("#cover-photo-input").value = "";
      document.querySelector("#remove-profile-picture").hidden = !profile?.avatar_url;
      document.querySelector("#remove-cover-photo").hidden = !profile?.cover_url;
      renderProfilePicturePreview(profile?.avatar_url || "");
      renderCoverPhotoPreview(profile?.cover_url || "");
    }
    document.querySelector("#account-dialog").showModal();
  }

  function renderProfilePicturePreview(source) {
    const preview = document.querySelector("#profile-picture-preview");
    const imageUrl = source && /^data:image\/jpeg;base64,/.test(source) ? source : safeImageUrl(source);
    preview.innerHTML = imageUrl
      ? `<img src="${escapeHtml(imageUrl)}" alt="">`
      : escapeHtml(initials(displayName()));
  }

  function renderCoverPhotoPreview(source) {
    const preview = document.querySelector("#cover-photo-preview");
    const imageUrl = source && /^data:image\/jpeg;base64,/.test(source) ? source : safeImageUrl(source);
    preview.textContent = imageUrl ? "" : "Cover photo preview";
    preview.style.backgroundImage = imageUrl ? `url("${imageUrl}")` : "";
  }

  function postById(card) {
    return posts.find((post) => post.id === card?.dataset.postId);
  }

  function postShareUrl(post) {
    const url = new URL(window.location.href);
    url.hash = `post=${encodeURIComponent(post.id)}`;
    return url.toString();
  }

  async function sharePost(post) {
    const url = postShareUrl(post);
    if (navigator.share) {
      try {
        await navigator.share({ title: "Gather", text: `${post.original_author_name || post.author_name} shared a post on Gather.`, url });
        showToast("Post shared.");
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("Post link copied.");
    } catch (error) {
      console.warn("Could not copy the post link.", error);
      window.prompt("Copy this link to share the post:", url);
    }
  }

  async function handlePostAction(button) {
    const card = button.closest("[data-post-id]");
    const post = postById(card);
    if (!post) return;
    try {
      switch (button.dataset.action) {
        case "like": {
          const query = client.from("post_likes");
          const result = post.liked
            ? await query.delete().eq("post_id", post.id).eq("user_id", authUser.id)
            : await query.insert({ post_id: post.id, user_id: authUser.id });
          if (result.error) throw result.error;
          await loadFeed();
          break;
        }
        case "save": {
          const query = client.from("post_saves");
          const result = post.saved
            ? await query.delete().eq("post_id", post.id).eq("user_id", authUser.id)
            : await query.insert({ post_id: post.id, user_id: authUser.id });
          if (result.error) throw result.error;
          await loadFeed();
          showToast(post.saved ? "Removed from your saved posts." : "Saved for a quieter moment.");
          break;
        }
        case "focus-comment":
          card.querySelector('input[name="comment"]').focus();
          break;
        case "share":
          await sharePost(post);
          break;
        case "repost": {
          const sourceId = post.repost_of || post.id;
          const existing = posts.find((item) => item.repost_of === sourceId && item.author_id === authUser.id);
          const result = existing
            ? await client.from("posts").delete().eq("id", existing.id).eq("author_id", authUser.id)
            : await client.rpc("create_gather_post", {
              p_content: post.content, p_media_urls: [], p_media_types: [], p_repost_of: sourceId,
            });
          if (result.error) throw result.error;
          await loadFeed();
          showToast(existing ? "Repost removed." : "Post reposted.");
          break;
        }
        case "undo-repost": {
          const result = await client.from("posts").delete().eq("id", post.id).eq("author_id", authUser.id);
          if (result.error) throw result.error;
          await loadFeed();
          showToast("Repost removed.");
          break;
        }
        case "reply-comment": {
          const form = button.closest(".comment-item").querySelector(".comment-reply-form");
          if (form) {
            form.hidden = false;
            form.querySelector("textarea").focus();
          }
          break;
        }
        case "open-reaction-picker": {
          const picker = button.closest(".comment-controls")?.querySelector(".comment-reaction-picker");
          if (!picker) break;
          const willOpen = picker.hidden;
          document.querySelectorAll(".comment-reaction-picker").forEach((element) => { element.hidden = true; });
          document.querySelectorAll('[data-action="open-reaction-picker"]').forEach((element) => element.setAttribute("aria-expanded", "false"));
          picker.hidden = !willOpen;
          button.setAttribute("aria-expanded", String(willOpen));
          break;
        }
        case "toggle-reaction": {
          if (!authUser) {
            openAccountDialog();
            showToast("Sign in to react to comments.");
            break;
          }
          const commentId = button.closest(".comment-item")?.dataset.commentId;
          const emoji = button.dataset.emoji;
          if (!commentId || !emoji) break;
          const existing = findCommentById(post.comments, commentId);
          if (!existing) break;
          existing.reactions = existing.reactions || [];
          const mineIndex = existing.reactions.findIndex((item) => item.user_id === authUser.id && item.emoji === emoji);
          const previous = existing.reactions.map((item) => ({ ...item }));
          if (mineIndex >= 0) existing.reactions.splice(mineIndex, 1);
          else existing.reactions.push({ comment_id: commentId, user_id: authUser.id, emoji });
          renderFeed();
          const { error } = await client.rpc("toggle_comment_reaction", { p_comment_id: commentId, p_emoji: emoji });
          if (error) {
            existing.reactions = previous;
            renderFeed();
            showError("Your reaction couldn't be saved.", error);
          } else {
            await loadFeed();
          }
          break;
        }
        case "cancel-comment-reply":
          button.closest(".comment-reply-form").hidden = true;
          break;
        case "edit":
          card.querySelector(".post-copy").hidden = true;
          card.querySelector(".post-image")?.setAttribute("hidden", "");
          card.querySelector(".post-edit-form").hidden = false;
          card.querySelector('[name="edit-text"]').focus();
          break;
        case "cancel-edit":
          if (card.querySelector(".post-edit-form").dataset.editVideoPreviewUrl) {
            URL.revokeObjectURL(card.querySelector(".post-edit-form").dataset.editVideoPreviewUrl);
          }
          pendingEditVideoFiles.delete(card.querySelector(".post-edit-form"));
          await loadFeed();
          break;
        case "remove-image":
          if (card.querySelector(".post-edit-form").dataset.editVideoPreviewUrl) {
            URL.revokeObjectURL(card.querySelector(".post-edit-form").dataset.editVideoPreviewUrl);
          }
          pendingEditVideoFiles.delete(card.querySelector(".post-edit-form"));
          card.querySelector(".post-edit-form").dataset.removeImage = "true";
          delete card.querySelector(".post-edit-form").dataset.editImageData;
          delete card.querySelector(".post-edit-form").dataset.editVideoPreviewUrl;
          card.querySelector(".edit-image-preview").innerHTML = "";
          card.querySelector(".post-image")?.remove();
          button.remove();
          break;
        case "archive-post": {
          const result = await client.from("posts").update({
            archived_at: new Date().toISOString(),
            deleted_at: null,
          }).eq("id", post.id).eq("author_id", authUser.id);
          if (result.error) throw result.error;
          await loadFeed();
          showToast("Your post was moved to Archive.");
          break;
        }
        case "move-to-bin":
        case "delete": {
          if (!window.confirm("Move this post to Bin? You can restore it for 30 days.")) break;
          const result = await client.from("posts").update({
            deleted_at: new Date().toISOString(),
            archived_at: null,
          }).eq("id", post.id).eq("author_id", authUser.id);
          if (result.error) throw result.error;
          await loadFeed();
          showToast("Your post was moved to Bin.");
          break;
        }
        case "restore-post": {
          const result = await client.from("posts").update({
            deleted_at: null,
            archived_at: null,
          }).eq("id", post.id).eq("author_id", authUser.id);
          if (result.error) throw result.error;
          await loadFeed();
          showToast("Your post was restored.");
          break;
        }
        case "permanent-delete": {
          if (!window.confirm("Permanently delete this post? This can't be undone.")) break;
          const result = await client.from("posts").delete()
            .eq("id", post.id).eq("author_id", authUser.id);
          if (result.error) throw result.error;
          await removeStoredPhoto(post.image_url);
          await loadFeed();
          showToast("Your post was permanently deleted.");
          break;
        }
        case "edit-comment": {
          const comment = button.closest(".comment-item");
          comment.querySelector(".comment-bubble").hidden = true;
          comment.querySelector(".comment-controls").hidden = true;
          comment.querySelector(".comment-edit-form").hidden = false;
          comment.querySelector("textarea").focus();
          break;
        }
        case "cancel-comment-edit":
          await loadFeed();
          break;
        case "delete-comment": {
          const comment = button.closest(".comment-item");
          const result = await client.from("comments").delete()
            .eq("id", comment.dataset.commentId).eq("author_id", authUser.id);
          if (result.error) throw result.error;
          await loadFeed();
          showToast("Your comment was deleted.");
          break;
        }
        case "menu":
          showToast("Thanks for helping keep Gather kind.");
          break;
        default:
          break;
      }
    } catch (error) {
      showError("That change couldn't be saved.", error);
    }
  }

  document.querySelector("#page-eyebrow").textContent = new Intl.DateTimeFormat("en-US", {
    weekday: "long", month: "long", day: "numeric",
  }).format(new Date()).toUpperCase();
  document.querySelector("#copyright-year").textContent = new Date().getFullYear();

  document.querySelector("#account-button").addEventListener("click", openAccountDialog);
  document.querySelector("#brand-refresh").addEventListener("click", (event) => {
    event.preventDefault();
    navigateTo("feed", { remember: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (authUser) {
      void loadFeed().then(() => showToast("News feed refreshed."));
      void loadStories();
    } else {
      showToast("News feed refreshed.");
    }
  });
  document.querySelector("#profile-page").addEventListener("click", (event) => {
    const messageButton = event.target.closest("[data-action='message-member']");
    if (messageButton) {
      void openMessageConversation(messageButton.dataset.messageUserId, viewedProfile);
      return;
    }
    const friendButton = event.target.closest("[data-action^='friend-']");
    if (friendButton) {
      void handleFriendAction(friendButton);
      return;
    }
    if (event.target.closest("#profile-page-edit")) {
      openAccountDialog();
      if (!authUser) showToast("Sign in or create an account to edit your profile.");
    }
  });
  document.querySelector("#friends-page").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "friends-sign-in") {
      openAccountDialog();
      return;
    }
    void handleFriendAction(button);
  });
  document.querySelector("#friends-page").addEventListener("input", (event) => {
    if (event.target.id !== "friend-search-input") return;
    friendQuery = event.target.value;
    const position = event.target.selectionStart;
    void searchFriendMembers(friendQuery).then(() => {
      const input = document.querySelector("#friend-search-input");
      if (input && document.activeElement !== input) {
        input.focus();
        if (position != null) input.setSelectionRange(position, position);
      }
    });
  });
  document.querySelector("#marketplace-page").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    void handleMarketplaceAction(button);
  });
  document.querySelector("#marketplace-page").addEventListener("change", (event) => {
    if (event.target.id !== "marketplace-category-filter") return;
    marketplaceCategory = event.target.value;
    renderMarketplacePage();
  });
  document.querySelector("#dating-page").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    void handleDatingAction(button);
  });
  document.querySelector("#dating-page").addEventListener("submit", (event) => {
    if (event.target.matches("#dating-profile-form")) void saveDatingProfile(event);
  });
  document.querySelector("#listing-dialog-close").addEventListener("click", () => document.querySelector("#listing-dialog").close());
  document.querySelector("#listing-dialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector("#listing-form").addEventListener("submit", submitListingForm);
  document.querySelector("#listing-form").addEventListener("change", async (event) => {
    if (event.target.name !== "photo") return;
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    const room = Math.max(0, 8 - pendingListingImageData.length);
    if (!room) {
      showToast("You can add up to 8 photos per listing.");
      return;
    }
    const accepted = files.slice(0, room);
    if (files.length > room) showToast(`Only the first ${room} photo${room === 1 ? "" : "s"} were added (8 max).`);
    for (const file of accepted) {
      try {
        pendingListingImageData.push(await imageToDataUrl(file));
      } catch (error) {
        showError("That photo couldn't be opened.", error);
      }
    }
    renderListingPhotoPreview();
  });
  document.querySelector("#listing-photo-preview").addEventListener("click", (event) => {
    const remove = event.target.closest(".remove-listing-photo");
    if (!remove) return;
    pendingListingImageData.splice(Number(remove.dataset.index), 1);
    renderListingPhotoPreview();
  });
  document.querySelector("#communities-page").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const community = communities.find((item) => item.id === button.dataset.communityId);
    switch (button.dataset.action) {
      case "community-sign-in":
        openAccountDialog();
        break;
      case "create-community":
        if (!authUser) {
          openAccountDialog();
          showToast("Sign in or create an account to make a Page or Group.");
          return;
        }
        editingCommunityId = null;
        pendingCommunityKind = button.dataset.kind === "group" ? "group" : "page";
        document.querySelector("#community-form").reset();
        document.querySelector("#community-submit").innerHTML = "Create community <span>↗</span>";
        document.querySelector("#community-dialog-title").textContent = pendingCommunityKind === "page" ? "Create a Page" : "Create a Group";
        document.querySelector("#community-dialog-description").textContent = pendingCommunityKind === "page"
          ? "Build a place for people to follow your updates."
          : "Start an open group where people can connect.";
        document.querySelector("#community-dialog").showModal();
        break;
      case "edit-community":
        if (!community || (community.creator_id !== authUser?.id && community.my_role !== "admin")) return;
        editingCommunityId = community.id;
        pendingCommunityKind = community.kind;
        document.querySelector("#community-form").elements.name.value = community.name;
        document.querySelector("#community-form").elements.description.value = community.description || "";
        document.querySelector("#community-submit").innerHTML = "Save changes <span>↗</span>";
        document.querySelector("#community-dialog-title").textContent = community.kind === "page" ? "Edit Page details" : "Edit Group details";
        document.querySelector("#community-dialog-description").textContent = "Update your community's name and description.";
        document.querySelector("#community-dialog").showModal();
        break;
      case "filter-communities":
        communityFilter = button.dataset.kind;
        activeCommunityId = null;
        activeCommunityRolesOpen = false;
        communityRoleCandidates = [];
        renderCommunities();
        break;
      case "open-community":
        activeCommunityId = community?.id || null;
        activeCommunityRolesOpen = false;
        communityRoleCandidates = [];
        renderCommunities();
        break;
      case "back-communities":
        activeCommunityId = null;
        activeCommunityRolesOpen = false;
        communityRoleCandidates = [];
        renderCommunities();
        break;
      case "manage-community-roles":
        if (!community || community.creator_id !== authUser?.id) return;
        activeCommunityRolesOpen = !activeCommunityRolesOpen;
        communityRoleCandidates = [];
        if (activeCommunityRolesOpen && !await loadCommunityRoleCandidates(community.id)) {
          activeCommunityRolesOpen = false;
          return;
        }
        renderCommunities();
        break;
      case "save-community-role": {
        if (!community || community.creator_id !== authUser?.id) return;
        const row = button.closest(".community-role-row");
        const userId = button.dataset.memberId;
        const selectedRole = row.querySelector(".community-role-select").value;
        try {
          const { error } = await client.rpc("set_community_member_role", {
            p_community_id: community.id,
            p_user_id: userId,
            p_role: selectedRole === "none" ? null : selectedRole,
          });
          if (error) throw error;
          await loadCommunityRoleCandidates(community.id);
          await loadCommunities();
          renderCommunities();
          showToast(selectedRole === "none" ? "Community access updated." : `${selectedRole === "admin" ? "Admin" : "Moderator"} access granted.`);
        } catch (error) {
          showError("Couldn't update this member's role.", error);
        }
        break;
      }
      case "toggle-membership":
        if (!community || !authUser || community.creator_id === authUser.id) return;
        try {
          const isMember = communityMemberIds.has(community.id);
          const result = isMember
            ? await client.from("community_members").delete()
              .eq("community_id", community.id).eq("user_id", authUser.id)
            : await client.from("community_members").insert({
              community_id: community.id,
              user_id: authUser.id,
            });
          if (result.error) throw result.error;
          await loadCommunities();
          showToast(isMember ? "You left the community." : `You joined ${community.kind === "page" ? "the Page" : "the Group"}.`);
        } catch (error) {
          showError("Couldn't update your community membership.", error);
        }
        break;
      default:
        break;
    }
  });
  document.querySelector("#community-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!authUser) {
      document.querySelector("#community-dialog").close();
      openAccountDialog();
      showToast("Sign in or create an account to make a Page or Group.");
      return;
    }
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    const description = form.elements.description.value.trim();
    if (!name) {
      showToast("Add a name for your community.");
      return;
    }
    if (editingCommunityId) {
      try {
        const { error } = await client.rpc("update_gather_community", {
          p_community_id: editingCommunityId,
          p_name: name,
          p_description: description,
        });
        if (error) throw error;
        editingCommunityId = null;
        document.querySelector("#community-dialog").close();
        await loadCommunities();
        renderCommunities();
        showToast("Community details updated.");
      } catch (error) {
        showError("Couldn't update community details.", error);
      }
      return;
    }
    try {
      const { data, error } = await client.from("communities").insert({
        creator_id: authUser.id,
        kind: pendingCommunityKind,
        name,
        description,
      }).select("id").single();
      if (error) throw error;
      editingCommunityId = null;
      activeCommunityId = data.id;
      document.querySelector("#community-dialog").close();
      await loadCommunities();
      renderCommunities();
      showToast(`${pendingCommunityKind === "page" ? "Your Page" : "Your Group"} was created.`);
    } catch (error) {
      showError("Couldn't create your Page or Group.", error);
    }
  });
  document.querySelector("#community-dialog-close").addEventListener("click", () => document.querySelector("#community-dialog").close());
  document.querySelector("#community-dialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector(".dialog-close").addEventListener("click", () => document.querySelector("#account-dialog").close());
  document.querySelector("#account-dialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelectorAll(".auth-tab").forEach((tab) => tab.addEventListener("click", () => showAuthMode(tab.dataset.authMode)));

  document.querySelector("#signup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    const dateOfBirth = form.elements.date_of_birth.value || null;
    const country = form.elements.country.value.trim();
    if (dateOfBirth && dateOfBirth > new Date().toISOString().slice(0, 10)) {
      showToast("Date of birth can't be in the future.");
      return;
    }
    const birthDate = dateOfBirth ? new Date(dateOfBirth) : null;
    const age = birthDate ? Math.floor((Date.now() - birthDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000)) : 0;
    if (age < 13) {
      showToast("You must be at least 13 years old to create a Gather account.");
      return;
    }
    try {
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { data: { display_name: name } },
      });
      if (error) {
        showError("Couldn't create your account.", error);
        return;
      }
      if (data.user) {
        const { error: profileError } = await client.rpc("update_gather_profile", {
          p_display_name: name,
          p_bio: "",
          p_home_location: "",
          p_state_location: "",
          p_avatar_url: null,
          p_cover_url: null,
          p_country: country || "",
          p_date_of_birth: dateOfBirth,
          p_bio_public: true,
          p_home_location_public: true,
          p_state_location_public: true,
          p_birthday_month_day_public: false,
          p_birthday_year_public: false,
        });
        if (profileError) {
          showError("Couldn't save your profile details.", profileError);
          return;
        }
      }
      form.reset();
      if (data.session) {
        await syncSession(data.session);
        const ageGroup = age >= 18 ? "adult" : "minor";
        window.GatherNews?.setUserAgeGroup(ageGroup);
        document.querySelector("#account-dialog").close();
        showToast(`Welcome to Gather, ${name.split(/\s+/)[0]}!`);
      } else {
        showToast("Check your email to confirm your new account, then sign in.");
        showAuthMode("signin");
      }
    } catch (error) {
      showError("Couldn't create your account.", error);
    }
  });

  document.querySelector("#signin-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: form.elements.email.value.trim(), password: form.elements.password.value,
      });
      if (error) {
        showError("Couldn't sign in.", error);
        return;
      }
      form.reset();
      await syncSession(data.session);
      document.querySelector("#account-dialog").close();
      showToast(`Welcome back, ${displayName().split(/\s+/)[0]}!`);
    } catch (error) {
      showError("Couldn't sign in.", error);
    }
  });

  document.querySelector("#profile-picture-input").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      pendingProfileImageData = await imageToDataUrl(file);
      removeProfileImage = false;
      renderProfilePicturePreview(pendingProfileImageData);
      document.querySelector("#remove-profile-picture").hidden = false;
    } catch (error) {
      showError("That profile picture couldn't be opened.", error);
      event.target.value = "";
    }
  });
  document.querySelector("#remove-profile-picture").addEventListener("click", () => {
    pendingProfileImageData = "";
    removeProfileImage = true;
    document.querySelector("#profile-picture-input").value = "";
    document.querySelector("#remove-profile-picture").hidden = true;
    renderProfilePicturePreview("");
  });
  document.querySelector("#cover-photo-input").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      pendingCoverImageData = await imageToDataUrl(file);
      removeCoverPhoto = false;
      renderCoverPhotoPreview(pendingCoverImageData);
      document.querySelector("#remove-cover-photo").hidden = false;
    } catch (error) {
      showError("That cover photo couldn't be opened.", error);
      event.target.value = "";
    }
  });
  document.querySelector("#remove-cover-photo").addEventListener("click", () => {
    pendingCoverImageData = "";
    removeCoverPhoto = true;
    document.querySelector("#cover-photo-input").value = "";
    document.querySelector("#remove-cover-photo").hidden = true;
    renderCoverPhotoPreview("");
  });

  document.querySelector("#profile-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const display_name = form.elements.name.value.trim();
    const bio = form.elements.bio.value.trim();
    const home_location = form.elements.home_location.value.trim();
    const state_location = form.elements.state_location.value.trim();
    const country = form.elements.country?.value.trim() || "";
    const date_of_birth = form.elements.date_of_birth.value || null;
    const bio_public = form.elements.bio_public.checked;
    const home_location_public = form.elements.home_location_public.checked;
    const state_location_public = form.elements.state_location_public.checked;
    const birthday_month_day_public = form.elements.birthday_month_day_public.checked;
    const birthday_year_public = form.elements.birthday_year_public.checked;
    const newEmail = form.elements.email.value.trim();
    if (date_of_birth && date_of_birth > new Date().toISOString().slice(0, 10)) {
      showToast("Date of birth can't be in the future.");
      return;
    }
    let newAvatarUrl = null;
    let newCoverUrl = null;
    try {
      if (pendingProfileImageData) newAvatarUrl = await uploadPhoto(pendingProfileImageData);
      if (pendingCoverImageData) newCoverUrl = await uploadPhoto(pendingCoverImageData);
      const avatar_url = removeProfileImage ? null : newAvatarUrl || profile?.avatar_url || null;
      const cover_url = removeCoverPhoto ? null : newCoverUrl || profile?.cover_url || null;
      const { error } = await client.rpc("update_gather_profile", {
        p_display_name: display_name,
        p_bio: bio,
        p_home_location: home_location,
        p_state_location: state_location,
        p_avatar_url: avatar_url,
        p_cover_url: cover_url,
        p_country: country,
        p_date_of_birth: date_of_birth,
        p_bio_public: bio_public,
        p_home_location_public: home_location_public,
        p_state_location_public: state_location_public,
        p_birthday_month_day_public: birthday_month_day_public,
        p_birthday_year_public: birthday_year_public,
      });
      if (error) {
        if (newAvatarUrl) await removeStoredPhoto(newAvatarUrl);
        if (newCoverUrl) await removeStoredPhoto(newCoverUrl);
        showError("Couldn't update your profile.", error);
        return;
      }
      const oldAvatarUrl = profile?.avatar_url;
      const oldCoverUrl = profile?.cover_url;
      profile = {
        ...profile, display_name, bio, home_location, state_location,
        bio_public, home_location_public, state_location_public,
        birth_month: date_of_birth ? Number(date_of_birth.slice(5, 7)) : null,
        birth_day: date_of_birth ? Number(date_of_birth.slice(8, 10)) : null,
        birth_year: date_of_birth ? Number(date_of_birth.slice(0, 4)) : null,
        avatar_url, cover_url,
      };
      privateProfile = { date_of_birth, birthday_month_day_public, birthday_year_public };
      pendingProfileImageData = "";
      pendingCoverImageData = "";
      removeProfileImage = false;
      removeCoverPhoto = false;
      updateIdentity();
      if (oldAvatarUrl && oldAvatarUrl !== avatar_url) await removeStoredPhoto(oldAvatarUrl);
      if (oldCoverUrl && oldCoverUrl !== cover_url) await removeStoredPhoto(oldCoverUrl);
      let message = "Your profile was updated.";
      if (newEmail && newEmail !== authUser.email) {
        const emailUpdate = await client.auth.updateUser({ email: newEmail });
        if (emailUpdate.error) {
          showError("Profile saved, but email couldn't be changed.", emailUpdate.error);
          return;
        }
        message = "Profile saved. Check your new email address to confirm the change.";
      }
      await loadFeed();
      if (activeView === "dating") void loadDating();
      document.querySelector("#account-dialog").close();
      showToast(message);
    } catch (error) {
      if (newAvatarUrl) await removeStoredPhoto(newAvatarUrl);
      if (newCoverUrl) await removeStoredPhoto(newCoverUrl);
      showError("Couldn't update your profile.", error);
    }
  });

  document.querySelector("#open-settings-button").addEventListener("click", () => {
    document.querySelector("#account-dialog").close();
    navigateTo("settings");
  });
  document.querySelector("#settings-page").addEventListener("click", async (event) => {
    const tab = event.target.closest("[data-settings-tab]");
    if (tab) {
      document.querySelectorAll("[data-settings-tab]").forEach((button) => {
        const selected = button === tab;
        button.classList.toggle("selected", selected);
        if (selected) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      });
      document.querySelectorAll("[data-settings-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.settingsPanel !== tab.dataset.settingsTab;
      });
      return;
    }
    if (event.target.closest('[data-settings-action="edit-profile"]')) {
      openAccountDialog();
      return;
    }
    if (event.target.closest('[data-settings-action="clear-bin"]')) {
      if (!authUser) {
        showToast("Sign in to clear your Bin.");
        return;
      }
      const binned = posts.filter((post) => post.author_id === authUser.id && post.deleted_at);
      if (!binned.length || !window.confirm(`Permanently delete all ${binned.length} posts in Bin? This can't be undone.`)) return;
      try {
        const { data, error } = await client.from("posts").delete()
          .eq("author_id", authUser.id)
          .not("deleted_at", "is", null)
          .select("image_url");
        if (error) throw error;
        await Promise.all((data || []).map((post) => removeStoredPhoto(post.image_url)));
        await loadFeed();
        showToast("Bin cleared.");
      } catch (error) {
        showError("Couldn't clear your Bin.", error);
      }
    }
  });
  document.querySelector("#settings-page").addEventListener("change", async (event) => {
    const control = event.target;
    if (control.id === "setting-browser-alerts") {
      if (!control.checked) {
        try {
          window.GatherSettings.set("browserAlerts", false);
          showToast("Browser alerts are off.");
        } catch (error) {
          showError("Couldn't save notification settings.", error);
          window.GatherSettings.syncControls();
        }
        return;
      }
      if (!authUser || typeof window.Notification === "undefined") {
        window.GatherSettings.syncControls();
        showToast("Browser alerts aren't available right now.");
        return;
      }
      try {
        let permission = window.Notification.permission;
        if (permission === "default") permission = await window.Notification.requestPermission();
        if (permission !== "granted") {
          window.GatherSettings.syncControls();
          showToast("Allow Gather notifications in your browser to enable alerts.");
          return;
        }
        window.GatherSettings.set("browserAlerts", true);
        showToast("Browser alerts are on for new posts.");
      } catch (error) {
        showError("Couldn't enable browser alerts.", error);
        window.GatherSettings.syncControls();
      }
      return;
    }
    if (!control.dataset.preference) return;
    try {
      const preferenceValue = control.dataset.preference === "theme"
        ? control.checked ? "dark" : "light"
        : control.type === "checkbox" ? control.checked : control.value;
      window.GatherSettings.set(control.dataset.preference, preferenceValue);
      renderUnreadMessageBadge();
      renderNotificationBadge();
    } catch (error) {
      showError("Couldn't save this setting.", error);
      window.GatherSettings.syncControls();
    }
  });
  document.querySelector("#settings-password-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!authUser?.email) {
      showToast("Sign in with an email and password to change your password.");
      return;
    }
    const form = event.currentTarget;
    const currentPassword = form.elements.current_password.value;
    const newPassword = form.elements.new_password.value;
    if (newPassword !== form.elements.confirm_password.value) {
      showToast("Your new passwords don't match.");
      return;
    }
    if (newPassword === currentPassword) {
      showToast("Choose a password different from your current one.");
      return;
    }
    try {
      const { error: verifyError } = await client.auth.signInWithPassword({
        email: authUser.email, password: currentPassword,
      });
      if (verifyError) {
        showError("Couldn't verify your current password.", verifyError);
        return;
      }
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        showError("Couldn't update your password.", error);
        return;
      }
      form.reset();
      showToast("Your password was updated.");
    } catch (error) {
      showError("Couldn't update your password.", error);
    }
  });

  document.querySelector("#signout-button").addEventListener("click", async () => {
    try {
      const { error } = await client.auth.signOut();
      if (error) {
        showError("Couldn't sign out.", error);
        return;
      }
      await syncSession(null);
      document.querySelector("#account-dialog").close();
      showToast("You've signed out.");
    } catch (error) {
      showError("Couldn't sign out.", error);
    }
  });

  document.querySelector("#post-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!authUser) {
      openAccountDialog();
      showToast("Sign in or create an account to post.");
      return;
    }
    const content = document.querySelector("#post-text").value.trim();
    if (!content && !pendingPostMedia.length) {
      showToast("Add a little text or choose a photo or video before sharing.");
      return;
    }
    const uploadedUrls = [];
    try {
      const mediaUrls = [];
      const mediaTypes = [];
      for (const item of pendingPostMedia) {
        const url = item.type === "video" ? await uploadVideo(item.file) : await uploadPhoto(item.data);
        uploadedUrls.push(url);
        mediaUrls.push(url);
        mediaTypes.push(item.type);
      }
      const { error } = await client.rpc("create_gather_post", {
        p_content: content,
        p_media_urls: mediaUrls,
        p_media_types: mediaTypes,
        p_repost_of: null,
      });
      if (error) throw error;
      document.querySelector("#post-text").value = "";
      document.querySelector("#char-count").textContent = "0 / 5000";
      document.querySelector("#post-image").value = "";
      clearPendingPostMedia();
      document.querySelector(".composer").classList.remove("expanded");
      navigateTo("feed", { remember: false });
      await loadFeed();
      showToast("Your little moment is out there.");
    } catch (error) {
      for (const url of uploadedUrls) await removeStoredPhoto(url);
      showError("Your post couldn't be shared.", error);
    }
  });

  document.querySelector("#post-cancel")?.addEventListener("click", () => {
    document.querySelector("#post-form").reset();
    document.querySelector("#post-text").value = "";
    document.querySelector("#char-count").textContent = "0 / 5000";
    document.querySelector("#post-image").value = "";
    clearPendingPostMedia();
    document.querySelector(".composer").classList.remove("expanded");
    showToast("Post cancelled.");
  });

  document.querySelector("#story-strip").addEventListener("click", (event) => {
    if (event.target.closest("[data-story-create]")) {
      if (!authUser) {
        openAccountDialog();
        showToast("Sign in to add a story.");
        return;
      }
      document.querySelector("#story-form").reset();
      document.querySelector("#story-create-dialog").showModal();
      return;
    }
    const storyButton = event.target.closest("[data-story-user-id]");
    if (storyButton) openStoryViewer(storyButton.dataset.storyUserId);
  });
  document.querySelector("#story-create-close").addEventListener("click", () => document.querySelector("#story-create-dialog").close());
  document.querySelector("#story-create-dialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector("#story-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!authUser) {
      document.querySelector("#story-create-dialog").close();
      openAccountDialog();
      showToast("Sign in to add a story.");
      return;
    }
    const form = event.currentTarget;
    const file = form.elements.media.files[0];
    if (!file) {
      showToast("Choose a photo or video to share.");
      return;
    }
    let mediaPath = "";
    try {
      const { path, mediaType } = await uploadStoryMedia(file);
      mediaPath = path;
      const { error } = await client.rpc("create_gather_story", {
        p_media_path: path,
        p_media_type: mediaType,
        p_caption: form.elements.caption.value.trim(),
      });
      if (error) throw error;
      mediaPath = "";
      form.reset();
      document.querySelector("#story-create-dialog").close();
      if (await loadStories()) showToast("Your story is live for 24 hours.");
    } catch (error) {
      if (mediaPath) {
        try {
          await removeStoredStoryMedia(mediaPath);
        } catch (cleanupError) {
          showError("The unused story media couldn't be removed.", cleanupError);
        }
      }
      showError("Your story couldn't be shared.", error);
    }
  });
  document.querySelector("#story-viewer-close").addEventListener("click", () => document.querySelector("#story-viewer-dialog").close());
  document.querySelector("#story-viewer-dialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector("#story-viewer-dialog").addEventListener("close", () => {
    storyViewerUserId = null;
    document.querySelector("#story-viewer-content").innerHTML = "";
  });
  document.querySelector("#story-viewer-content").addEventListener("click", (event) => {
    const button = event.target.closest("[data-story-nav]");
    if (!button) return;
    storyViewerIndex += button.dataset.storyNav === "next" ? 1 : -1;
    renderStoryViewer();
  });
  window.setInterval(() => {
    const activeStories = stories.filter((story) => Date.parse(story.expires_at) > Date.now());
    if (activeStories.length === stories.length) return;
    stories = activeStories;
    renderStories();
    if (document.querySelector("#story-viewer-dialog").open) renderStoryViewer();
  }, 60 * 1000);

  document.querySelector("#post-text").addEventListener("input", (event) => {
    document.querySelector("#char-count").textContent = `${event.target.value.length} / 5000`;
  });
  document.querySelector("#composer-prompt").addEventListener("click", expandComposer);
  document.querySelectorAll(".composer-actions button").forEach((button) => {
    button.addEventListener("click", () => {
      if (!expandComposer()) return;
      if (button.dataset.composeAction === "photo") document.querySelector("#post-image").click();
      if (button.dataset.composeAction === "feeling") showToast("Feeling good? Tell your people what's on your mind.");
      if (button.dataset.composeAction === "event") showToast("Life events are on the way. Share your news here!");
    });
  });
  function clearPendingPostMedia() {
    pendingPostMedia.forEach((item) => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); });
    pendingPostMedia = [];
    const preview = document.querySelector("#image-preview");
    preview.hidden = true;
    preview.innerHTML = "";
  }

  function renderPostMediaPreview() {
    const preview = document.querySelector("#image-preview");
    preview.hidden = !pendingPostMedia.length;
    preview.innerHTML = pendingPostMedia.length
      ? `<div class="composer-media-grid">${pendingPostMedia.map((item, index) => `<div class="composer-media-item">${item.type === "video" ? `<video src="${escapeHtml(item.previewUrl)}" muted playsinline aria-label="Video preview"></video>` : `<img src="${escapeHtml(item.data)}" alt="Photo preview">`}<button type="button" class="remove-preview" data-index="${index}" aria-label="Remove ${item.type === "video" ? "video" : "photo"} ${index + 1}">×</button></div>`).join("")}</div>`
      : "";
  }

  document.querySelector("#post-image").addEventListener("change", async (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    const room = Math.max(0, 8 - pendingPostMedia.length);
    if (!room) {
      showToast("You can add up to 8 photos and videos per post.");
      return;
    }
    const accepted = files.slice(0, room);
    if (files.length > room) showToast(`Only the first ${room} item${room === 1 ? "" : "s"} were added (8 max).`);
    for (const file of accepted) {
      try {
        if (file.type.startsWith("video/")) {
          await window.GatherMedia.validateVideoFile(file);
          const previewUrl = URL.createObjectURL(file);
          pendingPostMedia.push({ type: "video", file, previewUrl });
        } else {
          const data = await imageToDataUrl(file);
          pendingPostMedia.push({ type: "image", data });
        }
      } catch (error) {
        showError("That media couldn't be opened.", error);
      }
    }
    renderPostMediaPreview();
  });
  document.querySelector("#image-preview").addEventListener("click", (event) => {
    const remove = event.target.closest(".remove-preview");
    if (!remove) return;
    const [removed] = pendingPostMedia.splice(Number(remove.dataset.index), 1);
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    renderPostMediaPreview();
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest("#feed, #profile-posts, #settings-archive-posts, #settings-bin-posts")) return;
    const profileLink = event.target.closest("[data-user-profile-id]");
    if (profileLink) {
      void openMemberProfile(profileLink.dataset.userProfileId);
      return;
    }
    const button = event.target.closest("[data-action]");
    if (button) void handlePostAction(button);
  });
  document.addEventListener("change", async (event) => {
    if (!event.target.closest("#feed, #profile-posts, #settings-archive-posts, #settings-bin-posts")) return;
    if (!event.target.matches('[name="edit-image"]') || !event.target.files[0]) return;
    const form = event.target.closest(".post-edit-form");
    const file = event.target.files[0];
    try {
      if (form.dataset.editVideoPreviewUrl) URL.revokeObjectURL(form.dataset.editVideoPreviewUrl);
      delete form.dataset.editVideoPreviewUrl;
      delete form.dataset.editImageData;
      pendingEditVideoFiles.delete(form);
      if (file.type.startsWith("video/")) {
        await window.GatherMedia.validateVideoFile(file);
        const previewUrl = URL.createObjectURL(file);
        pendingEditVideoFiles.set(form, file);
        form.dataset.editVideoPreviewUrl = previewUrl;
        form.dataset.editMediaType = "video";
        form.dataset.removeImage = "false";
        form.querySelector(".edit-image-preview").innerHTML = `<video src="${escapeHtml(previewUrl)}" controls muted playsinline aria-label="Replacement video preview"></video>`;
      } else {
        form.dataset.editImageData = await imageToDataUrl(file);
        form.dataset.editMediaType = "image";
        form.dataset.removeImage = "false";
        form.querySelector(".edit-image-preview").innerHTML = `<img src="${escapeHtml(form.dataset.editImageData)}" alt="Replacement photo preview">`;
      }
    } catch (error) {
      showError("That media couldn't be opened.", error);
      event.target.value = "";
    }
  });
  document.addEventListener("submit", async (event) => {
    if (!event.target.closest("#feed, #profile-posts, #settings-archive-posts, #settings-bin-posts")) return;
    if (event.target.matches(".post-edit-form")) {
      event.preventDefault();
      const form = event.target;
      const card = form.closest("[data-post-id]");
      const post = postById(card);
      const content = form.elements["edit-text"].value.trim();
      const videoFile = pendingEditVideoFiles.get(form);
      const keepsMedia = ((Array.isArray(post.image_urls) && post.image_urls.length) || post.image_url) && form.dataset.removeImage !== "true";
      if (!content && !keepsMedia && !form.dataset.editImageData && !videoFile) {
        showToast("Add some text or a photo or video before saving.");
        return;
      }
      let newMediaUrl = null;
      const newMediaType = videoFile ? "video" : "image";
      try {
        if (videoFile) newMediaUrl = await uploadVideo(videoFile);
        else if (form.dataset.editImageData) newMediaUrl = await uploadPhoto(form.dataset.editImageData);
        const image_url = form.dataset.removeImage === "true" ? null : newMediaUrl || post.image_url;
        const image_urls = form.dataset.removeImage === "true"
          ? (newMediaUrl ? [newMediaUrl] : [])
          : newMediaUrl ? [newMediaUrl] : (post.image_urls || []);
        const media_type = image_url ? (newMediaUrl ? newMediaType : post.media_type || "image") : "image";
        const { error } = await client.from("posts").update({ content, image_url, image_urls, media_type })
          .eq("id", post.id).eq("author_id", authUser.id);
        if (error) {
          if (newMediaUrl) await removeStoredPhoto(newMediaUrl);
          throw error;
        }
        const previousMedia = Array.isArray(post.image_urls) && post.image_urls.length ? post.image_urls : post.image_url ? [post.image_url] : [];
        if (form.dataset.removeImage === "true" || newMediaUrl) {
          for (const url of previousMedia) { if (url !== image_url) await removeStoredPhoto(url); }
        }
        if (form.dataset.editVideoPreviewUrl) URL.revokeObjectURL(form.dataset.editVideoPreviewUrl);
        pendingEditVideoFiles.delete(form);
        await loadFeed();
        showToast("Your post was updated.");
      } catch (error) {
        showError("Your edit couldn't be saved.", error);
      }
      return;
    }
    if (event.target.matches(".comment-edit-form")) {
      event.preventDefault();
      const form = event.target;
      const comment = form.closest(".comment-item");
      const content = form.elements["edit-comment"].value.trim();
      if (!content) {
        showToast("A comment can't be empty.");
        return;
      }
      const { error } = await client.from("comments").update({ content })
        .eq("id", comment.dataset.commentId).eq("author_id", authUser.id);
      if (error) {
        showError("Your comment couldn't be updated.", error);
        return;
      }
      await loadFeed();
      showToast("Your comment was updated.");
      return;
    }
    if (event.target.matches(".comment-reply-form")) {
      event.preventDefault();
      const form = event.target;
      const card = form.closest("[data-post-id]");
      const parentComment = form.closest(".comment-item");
      const content = form.elements.reply.value.trim();
      if (!content) {
        showToast("A reply can't be empty.");
        return;
      }
      const { error } = await client.from("comments").insert({
        post_id: card.dataset.postId,
        author_id: authUser.id,
        content,
        parent_comment_id: parentComment.dataset.commentId,
      });
      if (error) {
        showError("Your reply couldn't be shared.", error);
        return;
      }
      await loadFeed();
      return;
    }
    if (!event.target.matches(".comment-form")) return;
    event.preventDefault();
    const card = event.target.closest("[data-post-id]");
    const text = event.target.elements.comment.value.trim();
    if (!text) return;
    const { error } = await client.from("comments").insert({
      post_id: card.dataset.postId, author_id: authUser.id, content: text,
    });
    if (error) {
      showError("Your comment couldn't be shared.", error);
      return;
    }
    await loadFeed();
  });

  document.querySelectorAll(".filter-button").forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.filter;
      navigateTo(filter === "saved" ? "saved" : "feed", { filter, remember: false });
    });
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const view = button.dataset.view;
      if (view === "search") {
        navigateTo("search", { search: "" });
        document.querySelector("#search-input")?.focus();
        return;
      }
      navigateTo(view);
    });
  });
  document.querySelector("#messages-button").addEventListener("click", () => {
    navigateTo("messages");
    void loadMessages();
  });
  document.querySelector("#back-button")?.addEventListener("click", goBack);
  document.querySelector("#messages-new-button").addEventListener("click", () => {
    if (!authUser) {
      openAccountDialog();
      showToast("Sign in to find members and send messages.");
      return;
    }
    messageSearchOpen = true;
    renderMessageRecipientResults();
    document.querySelector("#message-recipient-search").focus();
  });
  document.querySelector("#message-recipient-search").addEventListener("input", (event) => {
    messageSearchOpen = true;
    void searchMessageMembers(event.target.value);
  });
  document.querySelector("#messages-page").addEventListener("click", (event) => {
    const acceptButton = event.target.closest("[data-action='accept-message-request']");
    if (acceptButton) {
      void acceptMessageRequest(acceptButton.dataset.userId);
      return;
    }
    const rejectButton = event.target.closest("[data-action='reject-message-request']");
    if (rejectButton) {
      void rejectMessageRequest(rejectButton.dataset.userId);
      return;
    }
    const memberButton = event.target.closest("[data-message-user-id]");
    if (memberButton) {
      const person = messageRecipientResults.find((item) => item.id === memberButton.dataset.messageUserId) ||
        messageContacts.get(memberButton.dataset.messageUserId);
      void openMessageConversation(memberButton.dataset.messageUserId, person);
    }
  });
  document.querySelector("#messages-page").addEventListener("submit", (event) => {
    if (event.target.matches("#message-compose-form")) void sendSupabaseMessage(event);
  });
  document.querySelector("#search-input").addEventListener("input", (event) => {
    const previous = currentRoute();
    const wasSearch = activeView === "search";
    const nextTerm = event.target.value.trim();
    if (!wasSearch) {
      rememberRoute(previous);
      activeView = "search";
      activeFilter = "all";
    }
    searchTerm = nextTerm;
    document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === "all"));
    document.querySelectorAll("[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === activeView));
    if (searchTerm.length >= 2) void searchGatherMembers(searchTerm);
    else { searchMembers = []; searchMembersTerm = searchTerm; }
    renderFeed();
  });
  document.querySelector("#search-input").addEventListener("focus", () => {
    if (activeView !== "search") {
      rememberRoute(currentRoute());
      activeView = "search";
      activeFilter = "all";
      document.querySelectorAll("[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === activeView));
      renderFeed();
    }
  });
  document.querySelector("#search-results").addEventListener("click", (event) => {
    if (event.target.closest("[data-action='clear-search']")) {
      searchTerm = "";
      searchMembers = [];
      searchMembersTerm = "";
      const input = document.querySelector("#search-input");
      input.value = "";
      renderFeed();
      return;
    }
    const profileButton = event.target.closest("[data-action='search-member-profile']");
    if (profileButton) {
      void openMemberProfile(profileButton.dataset.userId);
      return;
    }
    const friendButton = event.target.closest("[data-action^='friend-']");
    if (friendButton) {
      void handleFriendAction(friendButton).then(() => { if (searchTerm) renderFeed(); });
      return;
    }
    const card = event.target.closest("[data-post-id]");
    if (card) {
      const button = event.target.closest("[data-action]");
      if (button && !event.target.closest(".comment-reaction-picker")) void handlePostAction(button);
      return;
    }
    const profileLink = event.target.closest("[data-user-profile-id]");
    if (profileLink) void openMemberProfile(profileLink.dataset.userProfileId);
  });
  document.querySelector("#search-results").addEventListener("submit", (event) => {
    if (!event.target.matches(".comment-form, .post-edit-form, .comment-edit-form, .comment-reply-form")) return;
    event.preventDefault();
    const form = event.target;
    const card = form.closest("[data-post-id]");
    const post = card ? postById(card) : null;
    if (!post) return;
    if (form.matches(".comment-form")) {
      const input = form.elements.comment;
      const content = input.value.trim();
      if (!content) return;
      void client.from("comments").insert({ post_id: post.id, author_id: authUser.id, content })
        .then(({ error }) => error ? showError("Your comment couldn't be shared.", error) : loadFeed());
    } else if (form.matches(".post-edit-form")) {
      const content = form.elements["edit-text"].value.trim();
      if (!content) { showToast("Add some text before saving."); return; }
      void client.from("posts").update({ content }).eq("id", post.id).eq("author_id", authUser.id)
        .then(({ error }) => error ? showError("That change couldn't be saved.", error) : loadFeed());
    }
  });
  document.querySelector(".mobile-search").addEventListener("click", () => {
    navigateTo("search", { search: "" });
    document.querySelector(".topbar")?.classList.add("search-open");
    document.querySelector("#search-input").focus();
  });
  document.querySelector("#mobile-create")?.addEventListener("click", expandComposer);
  document.querySelector("#notifications-page").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "notifications-sign-in") openAccountDialog();
    if (button.dataset.action === "notifications-refresh") void loadNotifications({ markRead: true }).then(renderNotificationsPage);
  });
  document.querySelector("#notifications-page").addEventListener("click", (event) => {
    const row = event.target.closest("button.notification-row[data-notification-id]");
    if (row) void openNotification(row);
  });
  document.querySelectorAll("[data-toast]").forEach((button) => button.addEventListener("click", () => showToast(button.dataset.toast)));
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      navigateTo("search", { search: searchTerm });
      const search = document.querySelector("#search-input");
      search.closest(".search-box").style.display = "flex";
      search.focus();
    }
    if (event.key === "Escape" && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });

  document.querySelector("#backend-status").hidden = true;
  document.querySelector("#auth-note").textContent = "Your account and shared posts are powered by Supabase.";
  document.querySelector("#profile-note").textContent = "Your profile is shared with signed-in members of this Gather community.";
  updateIdentity();
  showAuthMode("signup");
  client.auth.onAuthStateChange((event, session) => {
    if (event !== "INITIAL_SESSION") window.setTimeout(() => { void syncSession(session); }, 0);
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      showError("Couldn't connect to your account.", error);
      return;
    }
    void syncSession(data.session);
  }).catch((error) => showError("Couldn't connect to Supabase.", error));
};
