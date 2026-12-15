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
  let selectedStoryMusic = null;
  let storyMusicResults = [];
  let storyMusicCosts = { search: null, preview: null, sync: null, spendable: null };
  let communityFilter = "all";
  let activeCommunityId = null;
  let activeCommunityRolesOpen = false;
  let editingCommunityId = null;
  let pendingCommunityKind = "page";
  let searchTerm = "";
  let pendingImageData = "";
  let pendingVideoFile = null;
  let pendingVideoPreviewUrl = "";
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
    document.querySelector("#composer-prompt").textContent = `What's on your mind, ${name.split(/\s+/)[0]}?`;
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

  function renderComment(comment, nested = false) {
    const name = comment.profiles?.display_name || "Gather member";
    const isOwner = authUser && comment.author_id === authUser.id;
    const replyButton = nested ? "" : `<button type="button" class="text-button" data-action="reply-comment">Reply</button>`;
    const ownerButtons = isOwner ? `<button type="button" class="text-button" data-action="edit-comment">Edit</button><button type="button" class="text-button" data-action="delete-comment">Delete</button>` : "";
    const replies = nested ? "" : (comment.replies || []).map((reply) => renderComment(reply, true)).join("");
    return `<div class="comment-item ${nested ? "comment-reply" : ""}" data-comment-id="${escapeHtml(comment.id)}">
      ${avatar(name, comment.author_id, comment.profiles?.avatar_url)}<div class="comment-bubble"><strong><button class="profile-link" type="button" data-user-profile-id="${escapeHtml(comment.author_id)}">${escapeHtml(name)}</button></strong>${escapeHtml(comment.content)}</div>
      ${replyButton || ownerButtons ? `<div class="comment-controls">${replyButton}${ownerButtons}</div>` : ""}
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

  function renderPost(post, context = "feed") {
    const isOwner = authUser && post.author_id === authUser.id;
    const sourceAuthorName = post.original_author_name || post.author_name;
    const sourceAuthorId = post.original_author_id || post.author_id;
    const sourceAvatar = post.original_author_avatar_url || post.author_avatar_url;
    const sourceCreatedAt = post.original_created_at || post.created_at;
    const imageUrl = safeImageUrl(post.image_url);
    const likes = post.likes.length;
    const commentMarkup = post.comments.map((comment) => renderComment(comment)).join("");
    const commentCount = post.comment_count ?? totalCommentCount(post.comments);
    const repostCount = post.repost_count || 0;
    const managed = context === "bin" || context === "archive";
    const daysRemaining = daysUntilPostPurge(post);
    const retentionNote = managed
      ? `<p class="post-retention-note">Permanently deleted in ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"}.</p>`
      : "";
    const image = imageUrl
      ? post.media_type === "video"
        ? `<div class="post-image post-video"><video src="${escapeHtml(imageUrl)}" controls preload="metadata" playsinline aria-label="Video shared by ${escapeHtml(sourceAuthorName)}"></video></div>`
        : `<div class="post-image uploaded-image"><img src="${escapeHtml(imageUrl)}" alt="Photo shared by ${escapeHtml(sourceAuthorName)}"></div>`
      : "";
    return `<article class="post-card card" data-post-id="${escapeHtml(post.id)}">
      ${post.repost_of ? `<div class="repost-banner">${avatar(post.author_name, post.author_id, post.author_avatar_url)}<strong>${escapeHtml(post.author_name)}</strong> reposted</div>` : ""}
      <header class="post-header">${avatar(sourceAuthorName, sourceAuthorId, sourceAvatar)}<div><button class="post-author profile-link" type="button" data-user-profile-id="${escapeHtml(sourceAuthorId)}">${escapeHtml(sourceAuthorName)}</button><div class="post-meta">${escapeHtml(relativeTime(sourceCreatedAt))} <span>·</span> ♧</div></div>
      ${postOwnerControls(post, context, isOwner)}</header>
      <p class="post-copy">${escapeHtml(post.content)}</p>${image}${retentionNote}
      <form class="post-edit-form" hidden>
        <textarea name="edit-text" maxlength="5000" aria-label="Edit your post">${escapeHtml(post.content)}</textarea>
        <div class="edit-image-preview"></div>
        <div class="edit-image-row">${post.image_url ? `<button type="button" class="text-button" data-action="remove-image">Remove media</button>` : ""}<label class="text-button">Change photo or video<input type="file" name="edit-image" accept="image/*,video/mp4,video/webm" class="visually-hidden"></label></div>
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
      ? `<video src="${escapeHtml(mediaUrl)}" controls playsinline ${story.music_url ? "muted" : ""} aria-label="Story video"></video>`
      : `<img src="${escapeHtml(mediaUrl)}" alt="Story shared by ${escapeHtml(name)}">`;
    const musicPlayer = story.music_url
      ? `<div class="story-viewer-music"><span>♫ ${escapeHtml(story.music_title || "Story soundtrack")}${story.music_artist ? ` · ${escapeHtml(story.music_artist)}` : ""}</span><audio src="${escapeHtml(story.music_url)}" controls autoplay preload="none" aria-label="Story music"></audio></div>`
      : "";
    content.innerHTML = `<div class="story-viewer-frame">
      <div class="story-viewer-progress"><span style="width:${((storyViewerIndex + 1) / userStories.length) * 100}%"></span></div>
      <div class="story-viewer-header">${avatar(name, story.user_id, story.avatar_url)}<div class="story-viewer-author">${escapeHtml(name)}<div class="story-viewer-time">${escapeHtml(relativeTime(story.created_at))}</div></div></div>
      <div class="story-viewer-media">${media}</div>
      ${musicPlayer}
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
      const message = searchTerm ? "Try another search to find a moment." :
        activeView === "saved" || activeFilter === "saved" ? "Save a post and it will be waiting here." : "Be the first to share a little moment.";
      feed.innerHTML = `<div class="empty-state"><div class="empty-icon">✿</div><strong>It's a little quiet here</strong>${message}</div>`;
    } else {
      feed.innerHTML = filtered.map((post) => renderPost(post)).join("");
    }
    document.querySelector("#saved-count").textContent = posts.filter((post) => isActivePost(post) && post.saved).length;
    document.querySelector("#feed-heading").textContent = searchTerm ? "Search results" :
      activeView === "saved" || activeFilter === "saved" ? "Saved for later" :
      activeView === "friends" ? "Your people" : "From your people";
    document.querySelector("#feed-subheading").textContent = searchTerm ? `Showing matches for “${searchTerm}”` :
      activeView === "saved" || activeFilter === "saved" ? "The posts you've tucked away" :
      "The latest little moments from your friends";
    const isProfileView = activeView === "profile";
    const isCommunitiesView = activeView === "communities";
    const isSettingsView = activeView === "settings";
    const isMessagesView = activeView === "messages";
  const isGamesView = activeView === "games";
    document.querySelector("#feed-page").hidden = isProfileView || isCommunitiesView || isSettingsView || isMessagesView || isGamesView;
    document.querySelector("#profile-page").hidden = !isProfileView;
    document.querySelector("#communities-page").hidden = !isCommunitiesView;
    document.querySelector("#settings-page").hidden = !isSettingsView;
    document.querySelector("#messages-page").hidden = !isMessagesView;
  document.querySelector("#games-page").hidden = !isGamesView;
    document.querySelector(".layout").classList.toggle("profile-mode", isProfileView);
    document.querySelector(".layout").classList.toggle("communities-mode", isCommunitiesView);
    document.querySelector(".layout").classList.toggle("settings-mode", isSettingsView);
    document.querySelector(".layout").classList.toggle("messages-mode", isMessagesView);
  document.querySelector(".layout").classList.toggle("games-mode", isGamesView);
    if (isProfileView) renderProfilePage();
    if (isCommunitiesView) renderCommunities();
    if (isSettingsView) renderSettingsPage();
    if (isMessagesView) renderMessagesPage();
  if (isGamesView) window.GatherGames?.render();
    renderUnreadMessageBadge();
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
    mobileCount.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    count.hidden = unreadCount === 0 || !showBadges;
    mobileCount.hidden = unreadCount === 0 || !showBadges;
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
    const lastMessages = new Map();
    messages.forEach((message) => {
      const peerId = messagePeerId(message);
      const previous = lastMessages.get(peerId);
      if (!previous || new Date(message.created_at) > new Date(previous.created_at)) lastMessages.set(peerId, message);
    });
    const threads = [...lastMessages.entries()].sort((left, right) =>
      new Date(right[1].created_at) - new Date(left[1].created_at));
    threadList.innerHTML = threads.length
      ? threads.map(([peerId, latest]) => {
        const person = messageContacts.get(peerId) || { display_name: "Gather member", avatar_url: "" };
        const unreadCount = messages.filter((message) =>
          message.sender_id === peerId && message.recipient_id === authUser?.id && !message.read_at).length;
        return `<button class="message-contact-row ${activeMessageUserId === peerId ? "selected" : ""}" type="button" data-message-user-id="${escapeHtml(peerId)}">
          ${avatar(person.display_name, peerId, person.avatar_url)}
          <span class="message-contact-copy"><strong>${escapeHtml(person.display_name)}</strong><small>${escapeHtml(latest.body)}</small></span>
          ${unreadCount ? `<span class="message-unread-count">${unreadCount > 99 ? "99+" : unreadCount}</span>` : ""}
        </button>`;
      }).join("")
      : `<p class="message-list-empty">${authUser ? "No conversations yet. Find a member above to say hello." : "Sign in to start messaging other members."}</p>`;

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
    const thread = messages.filter((message) =>
      (message.sender_id === authUser.id && message.recipient_id === activeMessageUserId) ||
      (message.sender_id === activeMessageUserId && message.recipient_id === authUser.id))
      .sort((left, right) => new Date(left.created_at) - new Date(right.created_at));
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
      .select("id, sender_id, recipient_id, body, created_at, read_at")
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
    activeView = "messages";
    activeFilter = "all";
    searchTerm = "";
    document.querySelector("#search-input").value = "";
    renderFeed();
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
      activeView = "profile";
      activeFilter = "all";
      searchTerm = "";
      profilePosts = [];
      document.querySelector("#search-input").value = "";
      void loadProfilePosts(userId);
      renderFeed();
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
      activeView = "profile";
      activeFilter = "all";
      searchTerm = "";
      profilePosts = [];
      document.querySelector("#search-input").value = "";
      void loadProfilePosts(userId);
      renderFeed();
    } catch (error) {
      showError("Couldn't open this member's profile.", error);
    }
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
        ${showEditButton ? `<button id="profile-page-edit" class="primary-button" type="button" data-action="edit-profile">${authUser ? "Edit profile" : "Sign in to edit"}</button>` : `<button class="secondary-button" type="button" data-action="message-member" data-message-user-id="${escapeHtml(profileId)}">Message</button>`}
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
        .select("id, user_id, media_path, media_type, caption, music_path, music_track_id, music_title, music_artist, created_at, expires_at, profiles!stories_user_id_fkey(display_name, avatar_url)")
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
        let musicUrl = "";
        if (story.music_path) {
          const { data: signedMusic, error: signedMusicError } = await client.storage
            .from("gather-stories").createSignedUrl(story.music_path, remainingSeconds);
          if (signedMusicError) throw signedMusicError;
          musicUrl = signedMusic.signedUrl;
        }
        return {
          ...story,
          music_url: musicUrl,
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
        "id, author_id, content, image_url, media_type, repost_of, deleted_at, archived_at, created_at, profiles!posts_author_id_fkey(display_name, avatar_url)",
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

      const commentsById = new Map((commentsResult.data || []).map((comment) => [comment.id, { ...comment, replies: [] }]));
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
      if (!authUser && activeView === "messages") activeView = "feed";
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
        .on("postgres_changes", { event: "*", schema: "public", table: "communities" }, () => { void loadCommunities(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "community_members" }, () => { void loadCommunities(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "community_roles" }, () => { void loadCommunities(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => { void refreshMessages(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => { void loadStories(); })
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
            : await client.from("posts").insert({
              author_id: authUser.id,
              content: post.content,
              image_url: post.image_url,
              media_type: post.media_type || "image",
              repost_of: sourceId,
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
  document.querySelector("#profile-page").addEventListener("click", (event) => {
    const messageButton = event.target.closest("[data-action='message-member']");
    if (messageButton) {
      void openMessageConversation(messageButton.dataset.messageUserId, viewedProfile);
      return;
    }
    if (event.target.closest("#profile-page-edit")) {
      openAccountDialog();
      if (!authUser) showToast("Sign in or create an account to edit your profile.");
    }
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
    try {
      const { data, error } = await client.auth.signUp({
        email: form.elements.email.value.trim(),
        password: form.elements.password.value,
        options: { data: { display_name: form.elements.name.value.trim() } },
      });
      if (error) {
        showError("Couldn't create your account.", error);
        return;
      }
      form.reset();
      if (data.session) {
        await syncSession(data.session);
        document.querySelector("#account-dialog").close();
        showToast(`Welcome to Gather, ${displayName().split(/\s+/)[0]}!`);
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
    activeView = "settings";
    activeFilter = "all";
    searchTerm = "";
    document.querySelector("#search-input").value = "";
    renderFeed();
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
    if (!content && !pendingImageData && !pendingVideoFile) {
      showToast("Add a little text or choose a photo or video before sharing.");
      return;
    }
    let image_url = null;
    let media_type = "image";
    try {
      if (pendingVideoFile) {
        image_url = await uploadVideo(pendingVideoFile);
        media_type = "video";
      } else if (pendingImageData) {
        image_url = await uploadPhoto(pendingImageData);
      }
      const { error } = await client.from("posts").insert({
        author_id: authUser.id, content, image_url, media_type,
      });
      if (error) {
        if (image_url) await removeStoredPhoto(image_url);
        throw error;
      }
      document.querySelector("#post-text").value = "";
      document.querySelector("#char-count").textContent = "0 / 5000";
      document.querySelector("#post-image").value = "";
      document.querySelector("#image-preview").hidden = true;
      document.querySelector("#image-preview").innerHTML = "";
      pendingImageData = "";
      pendingVideoFile = null;
      if (pendingVideoPreviewUrl) URL.revokeObjectURL(pendingVideoPreviewUrl);
      pendingVideoPreviewUrl = "";
      document.querySelector(".composer").classList.remove("expanded");
      activeView = "feed";
      activeFilter = "all";
      document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === "all"));
      await loadFeed();
      showToast("Your little moment is out there.");
    } catch (error) {
      showError("Your post couldn't be shared.", error);
    }
  });

  document.querySelector("#story-strip").addEventListener("click", (event) => {
    if (event.target.closest("[data-story-create]")) {
      if (!authUser) {
        openAccountDialog();
        showToast("Sign in to add a story.");
        return;
      }
      document.querySelector("#story-form").reset();
      resetStoryMusicPicker();
      document.querySelector("#story-create-dialog").showModal();
      void loadStoryMusicCredits();
      return;
    }
    const storyButton = event.target.closest("[data-story-user-id]");
    if (storyButton) openStoryViewer(storyButton.dataset.storyUserId);
  });
  document.querySelector("#story-create-close").addEventListener("click", () => document.querySelector("#story-create-dialog").close());
  document.querySelector("#story-create-dialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  async function invokeStoryMusic(action, payload = {}) {
    const { data, error } = await client.functions.invoke("music-catalog", {
      body: { action, ...payload },
    });
    if (error) throw new Error(error.message || "Music service is unavailable.");
    if (data?.error) throw new Error(data.error);
    return data;
  }

  async function loadStoryMusicCredits() {
    const note = document.querySelector("#story-music-cost-note");
    try {
      const credits = await invokeStoryMusic("credits");
      storyMusicCosts = {
        search: Number(credits?.costs?.tracks_search_first_page ?? 0),
        preview: Number(credits?.costs?.track_detail ?? 0),
        sync: Number(credits?.costs?.sync ?? 0),
        spendable: Number(credits?.api_credits?.spendable ?? 0),
      };
      note.textContent = `Search: ${storyMusicCosts.search} credits. Each preview: ${storyMusicCosts.preview} credits. Add music to a story: ${storyMusicCosts.sync} credits to license the track. Available: ${storyMusicCosts.spendable}.`;
    } catch (error) {
      storyMusicCosts = { search: null, preview: null, sync: null, spendable: null };
      note.textContent = "Music credit rates couldn't be checked. Try again before searching or sharing.";
    }
  }

  function resetStoryMusicPicker() {
    selectedStoryMusic = null;
    storyMusicResults = [];
    const results = document.querySelector("#story-music-results");
    const selected = document.querySelector("#story-music-selected");
    const audio = document.querySelector("#story-music-preview");
    document.querySelector("#story-music-search").value = "";
    results.innerHTML = "";
    selected.hidden = true;
    selected.innerHTML = "";
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }

  async function searchStoryMusic() {
    const input = document.querySelector("#story-music-search");
    const query = input.value.trim();
    if (query.length < 2) {
      showToast("Enter at least two characters to search for music.");
      return;
    }
    if (storyMusicCosts.search === null) await loadStoryMusicCredits();
    if (storyMusicCosts.search === null) {
      showToast("Music credit rates are unavailable. Please try again.");
      return;
    }
    if (!window.confirm(`This music search uses ${storyMusicCosts.search} Rights Foundry credits. Continue?`)) return;

    const button = document.querySelector("#story-music-search-button");
    const results = document.querySelector("#story-music-results");
    button.disabled = true;
    button.textContent = "Searching…";
    results.innerHTML = '<p class="story-music-status">Finding tracks…</p>';
    try {
      const response = await invokeStoryMusic("search", { query });
      storyMusicResults = Array.isArray(response.data) ? response.data : [];
      results.innerHTML = storyMusicResults.length ? storyMusicResults.map((track) => `
        <article class="story-music-result">
          <div><strong>${escapeHtml(track.title || "Untitled track")}</strong><small>${escapeHtml(track.artist || "Unknown artist")} · ${Math.floor(Number(track.duration || 0) / 60)}:${String(Math.floor(Number(track.duration || 0) % 60)).padStart(2, "0")}</small></div>
          <div class="story-music-result-actions">
            <button type="button" data-story-music-preview="${escapeHtml(track.id)}">Preview</button>
            <button type="button" data-story-music-select="${escapeHtml(track.id)}">Select</button>
          </div>
        </article>`).join("") : '<p class="story-music-status">No tracks found. Try another search.</p>';
    } catch (error) {
      results.innerHTML = `<p class="story-music-status">${escapeHtml(error.message || "Music search failed.")}</p>`;
    } finally {
      button.disabled = false;
      button.textContent = "Search";
    }
  }

  function selectStoryMusic(trackId) {
    const track = storyMusicResults.find((item) => String(item.id) === String(trackId));
    if (!track) return;
    selectedStoryMusic = {
      id: String(track.id),
      title: String(track.title || "Untitled track"),
      artist: String(track.artist || ""),
    };
    const selected = document.querySelector("#story-music-selected");
    selected.hidden = false;
    selected.innerHTML = `<div><strong>Selected soundtrack</strong><span>${escapeHtml(selectedStoryMusic.title)} · ${escapeHtml(selectedStoryMusic.artist)}</span></div><button type="button" id="story-music-remove">Remove</button>`;
    document.querySelector("#story-music-preview").pause();
  }

  document.querySelector("#story-music-search-button").addEventListener("click", searchStoryMusic);
  document.querySelector("#story-music-search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchStoryMusic();
    }
  });
  document.querySelector("#story-music-results").addEventListener("click", async (event) => {
    const previewButton = event.target.closest("[data-story-music-preview]");
    const selectButton = event.target.closest("[data-story-music-select]");
    if (previewButton) {
      const track = storyMusicResults.find((item) => String(item.id) === previewButton.dataset.storyMusicPreview);
      if (!track) return;
      if (storyMusicCosts.preview === null) await loadStoryMusicCredits();
      if (storyMusicCosts.preview === null) {
        showToast("Preview credit rates are unavailable. Please try again.");
        return;
      }
      if (!window.confirm(`Getting this track's preview uses ${storyMusicCosts.preview} Rights Foundry credits. Continue?`)) return;
      previewButton.disabled = true;
      try {
        const previewResult = await invokeStoryMusic("preview", { track_id: track.id });
        const previewUrl = previewResult?.data?.asset_url;
        if (!previewUrl) throw new Error("No preview is available for this track.");
        const audio = document.querySelector("#story-music-preview");
        audio.src = previewUrl;
        audio.hidden = false;
        try { await audio.play(); } catch (error) { showToast("Press play on the preview player."); }
      } catch (error) {
        showToast(error.message || "This track preview couldn't be loaded.");
      } finally {
        previewButton.disabled = false;
      }
    }
    if (selectButton) selectStoryMusic(selectButton.dataset.storyMusicSelect);
  });
  document.querySelector("#story-music-selected").addEventListener("click", (event) => {
    if (event.target.id === "story-music-remove") resetStoryMusicPicker();
  });

  async function uploadLicensedStoryMusic(track) {
    const syncResult = await invokeStoryMusic("sync", { track_id: track.id });
    const downloadUrl = syncResult?.data?.download_url;
    if (!downloadUrl) throw new Error("The music licence was issued, but no audio file was returned.");
    const response = await fetch(downloadUrl);
    if (!response.ok) throw new Error("The licensed music file couldn't be downloaded.");
    const audioBlob = await response.blob();
    if (audioBlob.size > 50 * 1024 * 1024) throw new Error("This music file is larger than Gather's current story upload limit.");
    const path = `${authUser.id}/${crypto.randomUUID()}.wav`;
    const { error } = await client.storage.from("gather-stories").upload(path, audioBlob, {
      contentType: "audio/wav", cacheControl: "3600", upsert: false,
    });
    if (error) throw error;
    return path;
  }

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
    if (selectedStoryMusic) {
      if (storyMusicCosts.sync === null) await loadStoryMusicCredits();
      if (storyMusicCosts.sync === null) {
        showToast("Music credit rates are unavailable. Remove the music or try again.");
        return;
      }
      const enoughCredits = storyMusicCosts.spendable === null || storyMusicCosts.spendable >= storyMusicCosts.sync;
      if (!enoughCredits) {
        showToast("There aren't enough Rights Foundry credits to license this track.");
        return;
      }
      if (!window.confirm(`Adding "${selectedStoryMusic.title}" will license it for this story and use ${storyMusicCosts.sync} Rights Foundry credits. Continue?`)) return;
    }
    let mediaPath = "";
    let musicPath = "";
    try {
      const { path, mediaType } = await uploadStoryMedia(file);
      mediaPath = path;
      if (selectedStoryMusic) musicPath = await uploadLicensedStoryMusic(selectedStoryMusic);
      const { error } = await client.rpc("create_gather_story", {
        p_media_path: path,
        p_media_type: mediaType,
        p_caption: form.elements.caption.value.trim(),
        p_music_path: musicPath || null,
        p_music_track_id: selectedStoryMusic?.id || null,
        p_music_title: selectedStoryMusic?.title || null,
        p_music_artist: selectedStoryMusic?.artist || null,
      });
      if (error) throw error;
      mediaPath = "";
      musicPath = "";
      form.reset();
      resetStoryMusicPicker();
      document.querySelector("#story-create-dialog").close();
      if (await loadStories()) showToast("Your story is live for 24 hours.");
    } catch (error) {
      for (const unusedPath of [mediaPath, musicPath]) {
        if (!unusedPath) continue;
        try {
          await removeStoredStoryMedia(unusedPath);
        } catch (cleanupError) {
          showError("Unused story media couldn't be removed.", cleanupError);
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
  document.querySelector("#post-image").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const preview = document.querySelector("#image-preview");
      if (file.type.startsWith("video/")) {
        await window.GatherMedia.validateVideoFile(file);
        if (pendingVideoPreviewUrl) URL.revokeObjectURL(pendingVideoPreviewUrl);
        pendingImageData = "";
        pendingVideoFile = file;
        pendingVideoPreviewUrl = URL.createObjectURL(file);
        preview.innerHTML = `<video src="${escapeHtml(pendingVideoPreviewUrl)}" controls muted playsinline aria-label="Video preview"></video><button type="button" class="remove-preview" aria-label="Remove video">×</button>`;
      } else {
        pendingImageData = await imageToDataUrl(file);
        pendingVideoFile = null;
        if (pendingVideoPreviewUrl) URL.revokeObjectURL(pendingVideoPreviewUrl);
        pendingVideoPreviewUrl = "";
        preview.innerHTML = `<img src="${escapeHtml(pendingImageData)}" alt="Photo preview"><button type="button" class="remove-preview" aria-label="Remove photo">×</button>`;
      }
      preview.hidden = false;
    } catch (error) {
      showError("That media couldn't be opened.", error);
      event.target.value = "";
    }
  });
  document.querySelector("#image-preview").addEventListener("click", (event) => {
    if (!event.target.closest(".remove-preview")) return;
    pendingImageData = "";
    pendingVideoFile = null;
    if (pendingVideoPreviewUrl) URL.revokeObjectURL(pendingVideoPreviewUrl);
    pendingVideoPreviewUrl = "";
    document.querySelector("#post-image").value = "";
    const preview = document.querySelector("#image-preview");
    preview.hidden = true;
    preview.innerHTML = "";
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
      const keepsMedia = post.image_url && form.dataset.removeImage !== "true";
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
        const media_type = image_url ? (newMediaUrl ? newMediaType : post.media_type || "image") : "image";
        const { error } = await client.from("posts").update({ content, image_url, media_type })
          .eq("id", post.id).eq("author_id", authUser.id);
        if (error) {
          if (newMediaUrl) await removeStoredPhoto(newMediaUrl);
          throw error;
        }
        if ((form.dataset.removeImage === "true" || newMediaUrl) && post.image_url) await removeStoredPhoto(post.image_url);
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
      activeFilter = button.dataset.filter;
      activeView = activeFilter === "saved" ? "saved" : "feed";
      document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item === button));
      renderFeed();
    });
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      activeView = button.dataset.view;
      activeFilter = activeView === "saved" ? "saved" : "all";
      if (activeView === "profile") {
        viewedProfileUserId = authUser?.id || null;
        viewedProfile = profile;
        profilePosts = [];
        if (viewedProfileUserId) void loadProfilePosts(viewedProfileUserId);
      }
      if (activeView === "communities") {
        activeCommunityId = null;
        activeCommunityRolesOpen = false;
        communityRoleCandidates = [];
      }
      searchTerm = "";
      document.querySelector("#search-input").value = "";
      document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === activeFilter));
      document.querySelectorAll("[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === activeView));
      renderFeed();
    });
  });
  document.querySelector("#messages-button").addEventListener("click", () => {
    activeView = "messages";
    renderFeed();
    void loadMessages();
  });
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
    searchTerm = event.target.value.trim();
    activeView = "feed";
    activeFilter = "all";
    document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === "all"));
    renderFeed();
  });
  document.querySelector(".mobile-search").addEventListener("click", () => {
    const search = document.querySelector("#search-input");
    search.closest(".search-box").style.display = "flex";
    search.closest(".search-box").style.position = "absolute";
    search.closest(".search-box").style.left = "15px";
    search.closest(".search-box").style.right = "15px";
    search.closest(".search-box").style.width = "auto";
    search.focus();
  });
  document.querySelector("#mobile-create").addEventListener("click", expandComposer);
  document.querySelectorAll("[data-toast]").forEach((button) => button.addEventListener("click", () => showToast(button.dataset.toast)));
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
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
