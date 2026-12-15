const backendConfig = window.GATHER_SUPABASE_CONFIG || {};
const hasBackendConfig = Boolean(backendConfig.url || backendConfig.anonKey);
const backendConfigured = /^https:\/\/[^/]+\.supabase\.co$/.test(backendConfig.url || "") &&
  typeof backendConfig.anonKey === "string" && backendConfig.anonKey.length > 20;

if (hasBackendConfig) {
  if (typeof window.startGatherSupabaseApp === "function" && window.supabase?.createClient) {
    if (backendConfigured) {
      window.startGatherSupabaseApp(backendConfig);
    } else {
      const status = document.querySelector("#backend-status");
      status.hidden = false;
      status.textContent = "Supabase settings look incomplete. Check the project URL and public key in supabase-config.js.";
    }
  } else {
    const status = document.querySelector("#backend-status");
    status.hidden = false;
    status.textContent = "Supabase couldn't load. Check your internet connection and reload.";
  }
} else {
const PEOPLE = {};
const GUEST = {
  id: "alex", name: "Guest", email: "", bio: "", home_location: "",
  state_location: "", date_of_birth: "", bio_public: true, home_location_public: true,
  state_location_public: true, birthday_month_day_public: false, birthday_year_public: false,
  profileImage: "", coverImage: "", initials: "G", avatar: "avatar-me",
};
const UNKNOWN_PERSON = { name: "Gather member", initials: "GM", avatar: "avatar-user", imageData: "" };

const STORAGE_KEY = "gather-social-posts-v1";
const ACCOUNTS_KEY = "gather-social-accounts-v1";
const SESSION_KEY = "gather-social-active-account-v1";
const COMMUNITIES_KEY = "gather-social-communities-v1";
const MESSAGES_KEY = "gather-social-messages-v1";
const STORIES_KEY = "gather-social-stories-v1";
const PROFILE_VIEW_KEY = "gather-profile-view-id";
const VIDEO_DB_NAME = "gather-social-video-posts";
const POST_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const STORY_RETENTION_MS = 24 * 60 * 60 * 1000;
const accounts = loadAccounts();
let activeUserId = localStorage.getItem(SESSION_KEY);
if (!accounts.some((account) => account.id === activeUserId)) activeUserId = null;
let identityUserId = activeUserId;
accounts.forEach((account) => {
  PEOPLE[account.id] = {
    id: account.id, name: account.name, initials: initialsFor(account.name), avatar: "avatar-user",
    imageData: account.profileImage || "", coverImage: account.coverImage || "", createdAt: account.createdAt, bio: account.bio || "",
    home_location: account.home_location || "", state_location: account.state_location || "",
    date_of_birth: account.date_of_birth || "", bio_public: account.bio_public !== false,
    home_location_public: account.home_location_public !== false,
    state_location_public: account.state_location_public !== false,
    birthday_month_day_public: account.birthday_month_day_public === true || account.date_of_birth_public === true,
    birthday_year_public: account.birthday_year_public === true || account.date_of_birth_public === true,
  };
});
let posts = loadPosts();
let stories = loadStories();
let messages = loadMessages();
purgeExpiredLocalPosts();
purgeExpiredLocalStories();
let activeFilter = "all";
let viewedProfileUserId = sessionStorage.getItem(PROFILE_VIEW_KEY);
let activeView = viewedProfileUserId ? "profile" : "feed";
let communityFilter = "all";
let activeCommunityId = null;
let activeCommunityRolesOpen = false;
let editingCommunityId = null;
let pendingCommunityKind = "page";
let searchTerm = "";
let toastTimer;
let pendingImageData = "";
let pendingVideoFile = null;
let pendingVideoPreviewUrl = "";
const localVideoObjectUrls = new Map();
const pendingEditVideoFiles = new WeakMap();
let pendingProfileImageData = "";
let pendingCoverImageData = "";
let removeProfileImage = false;
let removeCoverPhoto = false;
let pendingSharedPostId = new URLSearchParams(window.location.hash.slice(1)).get("post");
let communities = loadCommunities();
let activeMessageUserId = null;
let messageSearchOpen = false;
let storyViewerUserId = null;
let storyViewerIndex = 0;

function initialsFor(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

function currentUser() {
  return accounts.find((account) => account.id === activeUserId) || GUEST;
}

function loadAccounts() {
  try {
    const stored = JSON.parse(localStorage.getItem(ACCOUNTS_KEY));
    if (Array.isArray(stored)) {
      return stored.filter((account) => account && typeof account.id === "string" &&
        typeof account.name === "string" && typeof account.email === "string" &&
        typeof account.salt === "string" && typeof account.passwordHash === "string")
        .map((account) => {
          if (account.createdAt && !Number.isNaN(new Date(account.createdAt).getTime())) return account;
          const createdAt = /^user-(\d+)-/.exec(account.id)?.[1];
          return createdAt ? { ...account, createdAt: new Date(Number(createdAt)).toISOString() } : account;
        });
    }
  } catch (error) {
    console.warn("Could not load Gather accounts.", error);
  }
  return [];
}

function persistAccounts() {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch (error) {
    console.warn("Could not save Gather accounts.", error);
    showToast("Your browser couldn't save this account.");
    return false;
  }
  return true;
}

function refreshIdentity() {
  if (identityUserId !== activeUserId) {
    const storyViewer = document.querySelector("#story-viewer-dialog");
    if (storyViewer.open) storyViewer.close();
    identityUserId = activeUserId;
  }
  const user = currentUser();
  const initials = initialsFor(user.name);
  const avatarClass = activeUserId ? "avatar-user" : "avatar-me";
  PEOPLE[user.id] = {
    id: user.id, name: user.name, initials, avatar: avatarClass, imageData: user.profileImage || "",
    coverImage: user.coverImage || "", createdAt: user.createdAt, bio: user.bio || "", home_location: user.home_location || "",
    state_location: user.state_location || "", date_of_birth: user.date_of_birth || "",
    bio_public: user.bio_public !== false, home_location_public: user.home_location_public !== false,
    state_location_public: user.state_location_public !== false,
    birthday_month_day_public: user.birthday_month_day_public === true || user.date_of_birth_public === true,
    birthday_year_public: user.birthday_year_public === true || user.date_of_birth_public === true,
  };
  document.querySelector("#account-name").textContent = user.name;
  document.querySelector("#sidebar-name").textContent = user.name;
  document.querySelectorAll(".current-avatar").forEach((element) => {
    const imageData = user.profileImage && /^data:image\/jpeg;base64,/.test(user.profileImage) ? user.profileImage : "";
    element.innerHTML = imageData ? `<img src="${escapeHtml(imageData)}" alt="">` : escapeHtml(initials);
    element.className = `avatar ${avatarClass} current-avatar`;
  });
  document.querySelector("#composer-prompt").textContent = `What's happening in ${user.name.split(/\s+/)[0]}'s world?`;
}

function loadPosts() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(stored)) return stored.filter((post) => post && !String(post.id || "").startsWith("seed-")).map((post) => ({
      ...post,
      comments: normalizeComments(post.comments, post.id),
    }));
  } catch (error) {
    console.warn("Could not load saved Gather posts.", error);
  }
  return [];
}

function loadStories() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORIES_KEY));
    if (!Array.isArray(stored)) return [];
    const memberIds = new Set(accounts.map((account) => account.id));
    return stored.filter((story) => story && typeof story.id === "string" &&
      memberIds.has(story.userId) && typeof story.createdAt === "string" &&
      Number.isFinite(Date.parse(story.expiresAt)) &&
      (story.mediaType === "image" || story.mediaType === "video") &&
      (story.mediaType === "image" ? typeof story.imageData === "string" : typeof story.videoId === "string"));
  } catch (error) {
    console.warn("Could not load saved Gather stories.", error);
    return [];
  }
}

function persistStories() {
  try {
    localStorage.setItem(STORIES_KEY, JSON.stringify(stories.map(({ videoUrl, videoMissing, ...story }) => story)));
    return true;
  } catch (error) {
    console.warn("Could not save Gather stories.", error);
    showToast("Your browser couldn't save this story.");
    return false;
  }
}

function normalizeComments(comments, postId, parentId = "root") {
  if (!Array.isArray(comments)) return [];
  return comments.map((comment, index) => {
    const id = comment.id || `${postId}-comment-${parentId}-${index}`;
    return { ...comment, id, replies: normalizeComments(comment.replies, postId, id) };
  });
}

function persistPosts() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(posts.map(({ videoUrl, videoMissing, ...post }) => post)));
  } catch (error) {
    console.warn("Could not save Gather posts.", error);
    showToast("Your browser couldn't save this change.");
  }
}

function openLocalVideoDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(VIDEO_DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("videos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("The video store couldn't be opened."));
  });
}

async function saveLocalVideo(file) {
  const database = await openLocalVideoDatabase();
  const videoId = `video-${crypto.randomUUID()}`;
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("videos", "readwrite");
      transaction.objectStore("videos").put(file, videoId);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("The video couldn't be saved."));
      transaction.onabort = () => reject(transaction.error || new Error("The video couldn't be saved."));
    });
  } finally {
    database.close();
  }
  return videoId;
}

async function getLocalVideo(videoId) {
  const database = await openLocalVideoDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction("videos", "readonly").objectStore("videos").get(videoId);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("The saved video couldn't be read."));
    });
  } finally {
    database.close();
  }
}

async function removeLocalVideo(videoId) {
  if (!videoId || posts.some((post) => post.videoId === videoId)) return;
  const database = await openLocalVideoDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("videos", "readwrite");
      transaction.objectStore("videos").delete(videoId);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("The video couldn't be removed."));
      transaction.onabort = () => reject(transaction.error || new Error("The video couldn't be removed."));
    });
  } finally {
    database.close();
  }
  const objectUrl = localVideoObjectUrls.get(videoId);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  localVideoObjectUrls.delete(videoId);
}

function clearPendingEditVideo(form) {
  const selection = pendingEditVideoFiles.get(form);
  if (selection?.previewUrl) URL.revokeObjectURL(selection.previewUrl);
  pendingEditVideoFiles.delete(form);
  delete form.dataset.editVideoPreviewUrl;
}

function removeUnusedLocalVideos(videoIds) {
  Array.from(new Set(videoIds.filter(Boolean))).forEach((videoId) => {
    void removeLocalVideo(videoId).catch((error) => console.error("Could not remove a Gather video.", error));
  });
}

async function hydrateLocalVideos() {
  try {
    const videos = Array.from(new Set([
      ...posts.map((post) => post.videoId),
      ...stories.filter((story) => story.mediaType === "video").map((story) => story.videoId),
    ].filter(Boolean)));
    await Promise.all(videos.map(async (videoId) => {
      if (localVideoObjectUrls.has(videoId)) return;
      const video = await getLocalVideo(videoId);
      if (!video) {
        console.warn("A saved Gather video is missing from browser storage.", videoId);
        posts.filter((post) => post.videoId === videoId).forEach((post) => { post.videoMissing = true; });
        stories.filter((story) => story.videoId === videoId).forEach((story) => { story.videoMissing = true; });
        return;
      }
      localVideoObjectUrls.set(videoId, URL.createObjectURL(video));
    }));
    posts.forEach((post) => {
      if (post.videoId) post.videoUrl = localVideoObjectUrls.get(post.videoId) || "";
    });
    stories.forEach((story) => {
      if (story.videoId) story.videoUrl = localVideoObjectUrls.get(story.videoId) || "";
    });
    renderFeed();
  } catch (error) {
    console.error("Could not load saved Gather videos.", error);
    posts.forEach((post) => {
      if (post.videoId) post.videoMissing = true;
    });
    stories.forEach((story) => {
      if (story.videoId) story.videoMissing = true;
    });
    renderFeed();
    showToast("A saved video couldn't be loaded from this browser.");
  }
}

function purgeExpiredLocalStories() {
  const now = Date.now();
  const expired = stories.filter((story) => Date.parse(story.expiresAt) <= now);
  if (!expired.length) return false;
  const expiredIds = new Set(expired.map((story) => story.id));
  stories = stories.filter((story) => !expiredIds.has(story.id));
  persistStories();
  removeUnusedLocalVideos(expired.map((story) => story.videoId).filter(Boolean));
  if (storyViewerUserId && !stories.some((story) => story.userId === storyViewerUserId)) {
    document.querySelector("#story-viewer-dialog").close();
  }
  return true;
}

function purgeExpiredLocalPosts() {
  const cutoff = Date.now() - POST_RETENTION_MS;
  const expiredVideoIds = posts
    .filter((post) => {
      const markedAt = post.deletedAt || post.archivedAt;
      const timestamp = markedAt ? Date.parse(markedAt) : NaN;
      return Number.isFinite(timestamp) && timestamp <= cutoff;
    })
    .map((post) => post.videoId)
    .filter(Boolean);
  const retained = posts.filter((post) => {
    const markedAt = post.deletedAt || post.archivedAt;
    const timestamp = markedAt ? Date.parse(markedAt) : NaN;
    return !Number.isFinite(timestamp) || timestamp > cutoff;
  });
  if (retained.length === posts.length) return false;
  posts = retained;
  persistPosts();
  removeUnusedLocalVideos(expiredVideoIds);
  return true;
}

window.setInterval(() => {
  if (purgeExpiredLocalPosts()) renderFeed();
}, 60 * 60 * 1000);
window.setInterval(() => {
  if (purgeExpiredLocalStories()) renderFeed();
}, 60 * 1000);

function isActivePost(post) {
  return !post.deletedAt && !post.archivedAt;
}

function daysUntilPostPurge(post) {
  const markedAt = post.deletedAt || post.archivedAt;
  const timestamp = markedAt ? Date.parse(markedAt) : NaN;
  return Number.isFinite(timestamp)
    ? Math.max(0, Math.ceil((timestamp + POST_RETENTION_MS - Date.now()) / (24 * 60 * 60 * 1000)))
    : 30;
}

function loadCommunities() {
  try {
    const stored = JSON.parse(localStorage.getItem(COMMUNITIES_KEY));
    if (Array.isArray(stored)) {
      return stored.filter((community) => community && typeof community.id === "string" &&
        (community.kind === "page" || community.kind === "group") &&
        typeof community.name === "string" && typeof community.creatorId === "string" &&
        Array.isArray(community.memberIds));
    }
  } catch (error) {
    console.warn("Could not load Gather pages and groups.", error);
  }
  return [];
}

function persistCommunities() {
  try {
    localStorage.setItem(COMMUNITIES_KEY, JSON.stringify(communities));
    return true;
  } catch (error) {
    console.warn("Could not save Gather pages and groups.", error);
    showToast("Your browser couldn't save this community.");
    return false;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function avatar(person, extraClass = "") {
  const details = PEOPLE[person] || UNKNOWN_PERSON;
  const image = details.imageData && /^data:image\/jpeg;base64,/.test(details.imageData)
    ? `<img src="${escapeHtml(details.imageData)}" alt="">` : escapeHtml(details.initials);
  return `<span class="avatar ${details.avatar} ${extraClass}" aria-hidden="true">${image}</span>`;
}

function visiblePosts() {
  let result = posts.filter(isActivePost).reverse();
  if (activeView === "friends") result = result.filter((post) => post.person !== "alex");
  if (activeView === "saved" || activeFilter === "saved") result = result.filter((post) => post.saved);
  if (activeFilter === "following") result = result.filter((post) => post.person !== "alex");
  if (searchTerm) {
    const query = searchTerm.toLowerCase();
    result = result.filter((post) => {
      const author = PEOPLE[post.person]?.name || "";
      return `${author} ${post.text} ${commentText(post.comments)}`.toLowerCase().includes(query);
    });
  }
  return result;
}

function commentText(comments) {
  return comments.map((comment) => `${comment.text} ${commentText(comment.replies || [])}`).join(" ");
}

function totalCommentCount(comments) {
  return comments.reduce((total, comment) => total + 1 + totalCommentCount(comment.replies || []), 0);
}

function findComment(comments, commentId) {
  for (const comment of comments) {
    if (comment.id === commentId) return comment;
    const reply = findComment(comment.replies || [], commentId);
    if (reply) return reply;
  }
  return null;
}

function renderComment(comment, nested = false) {
  const commenter = PEOPLE[comment.person] || UNKNOWN_PERSON;
  const isOwner = comment.person === currentUser().id;
  const replies = nested ? "" : (comment.replies || []).map((reply) => renderComment(reply, true)).join("");
  const replyButton = nested ? "" : `<button type="button" class="text-button" data-action="reply-comment">Reply</button>`;
  const editButton = isOwner ? `<button type="button" class="text-button" data-action="edit-comment">Edit</button>` : "";
  return `<div class="comment-item ${nested ? "comment-reply" : ""}" data-comment-id="${escapeHtml(comment.id)}">
    ${avatar(comment.person)}<div class="comment-bubble"><strong><button class="profile-link" type="button" data-user-profile-id="${escapeHtml(comment.person)}">${escapeHtml(commenter.name)}</button></strong>${escapeHtml(comment.text)}</div>
    ${replyButton || editButton ? `<div class="comment-controls">${replyButton}${editButton}</div>` : ""}
    <form class="comment-edit-form" hidden><textarea name="edit-comment" maxlength="240" aria-label="Edit your comment">${escapeHtml(comment.text)}</textarea><div class="edit-actions"><button type="button" class="text-button" data-action="cancel-comment-edit">Cancel</button><button type="submit" class="primary-button">Save</button></div></form>
    ${nested ? "" : `<form class="comment-reply-form" hidden><textarea name="reply" maxlength="240" aria-label="Reply to ${escapeHtml(commenter.name)}" placeholder="Write a reply..."></textarea><div class="edit-actions"><button type="button" class="text-button" data-action="cancel-comment-reply">Cancel</button><button type="submit" class="primary-button">Reply</button></div></form>`}
    ${replies ? `<div class="comment-replies">${replies}</div>` : ""}
  </div>`;
}

function postOwnerControls(post, context, isOwner, currentUserId) {
  if (!isOwner) return `<button class="post-menu" aria-label="More post options" data-action="menu">···</button>`;
  if (context === "bin") {
    return `<div class="settings-post-actions"><button type="button" data-action="restore-post">Restore</button><button class="danger-text-button" type="button" data-action="permanent-delete">Delete permanently</button></div>`;
  }
  if (context === "archive") {
    return `<div class="settings-post-actions"><button type="button" data-action="restore-post">Return to feed</button><button class="danger-text-button" type="button" data-action="move-to-bin">Move to bin</button></div>`;
  }
  const repostControl = post.repostedBy === currentUserId
    ? `<button type="button" data-action="undo-repost">Undo repost</button>`
    : post.repostOf ? "" : `<button type="button" data-action="edit">Edit</button>`;
  return `<div class="owner-controls">${repostControl}<button type="button" data-action="archive-post">Archive</button><button type="button" data-action="move-to-bin">Move to bin</button></div>`;
}

function renderPost(post, context = "feed") {
  const person = PEOPLE[post.person] || UNKNOWN_PERSON;
  const isOwner = post.person === currentUser().id && !post.repostOf;
  const currentUserId = currentUser().id;
  const sourcePostId = post.repostOf || post.id;
  const alreadyReposted = posts.some((item) => isActivePost(item) && item.repostOf === sourcePostId && item.repostedBy === currentUserId);
  const repostCount = posts.filter((item) => isActivePost(item) && item.repostOf === sourcePostId).length;
  const commentCount = totalCommentCount(post.comments);
  const comments = post.comments.map((comment) => renderComment(comment)).join("");
  const repostedBy = post.repostedBy ? PEOPLE[post.repostedBy] : null;
  const managed = context === "bin" || context === "archive";
  const retentionNote = managed
    ? `<p class="post-retention-note">Permanently deleted in ${daysUntilPostPurge(post)} ${daysUntilPostPurge(post) === 1 ? "day" : "days"}.</p>`
    : "";
  const image = post.mediaType === "video" && post.videoId
    ? post.videoUrl
      ? `<div class="post-image post-video"><video src="${escapeHtml(post.videoUrl)}" controls preload="metadata" playsinline aria-label="Video shared by ${escapeHtml(person.name)}"></video></div>`
      : `<div class="post-image post-video"><p>${post.videoMissing ? "Video unavailable in this browser." : "Loading video..."}</p></div>`
    : post.imageData && /^data:image\/(?:jpeg|png|webp);base64,/.test(post.imageData)
      ? `<div class="post-image uploaded-image"><img src="${escapeHtml(post.imageData)}" alt="Photo shared by ${escapeHtml(person.name)}"></div>`
      : post.image ? `<div class="post-image post-image-${escapeHtml(post.image)}"><span class="post-image-label">${escapeHtml(post.imageLabel || "")}</span></div>` : "";
  const likes = Number(post.likes) || 0;
  return `<article class="post-card card" data-post-id="${escapeHtml(post.id)}">
    ${repostedBy ? `<div class="repost-banner">${avatar(post.repostedBy)}<strong>${escapeHtml(repostedBy.name)}</strong> reposted</div>` : ""}
    <header class="post-header">${avatar(post.person)}<div><button class="post-author profile-link" type="button" data-user-profile-id="${escapeHtml(post.person)}">${escapeHtml(person.name)}</button><div class="post-meta">${escapeHtml(post.time)} <span>·</span> ♧</div></div>${postOwnerControls(post, context, isOwner || post.repostedBy === currentUserId, currentUserId)}</header>
    <p class="post-copy">${escapeHtml(post.text)}</p>${image}${retentionNote}
    <form class="post-edit-form" hidden>
      <textarea name="edit-text" maxlength="5000" aria-label="Edit your post">${escapeHtml(post.text)}</textarea>
      <div class="edit-image-preview"></div>
      <div class="edit-image-row">${post.imageData || post.videoId ? `<button type="button" class="text-button" data-action="remove-image">Remove media</button>` : ""}<label class="text-button">Change photo or video<input type="file" name="edit-image" accept="image/*,video/mp4,video/webm" class="visually-hidden"></label></div>
      <div class="edit-actions"><button type="button" class="text-button" data-action="cancel-edit">Cancel</button><button type="submit" class="primary-button">Save edit</button></div>
    </form>
    <div class="post-stats"><span class="reaction-summary">${likes ? `<span class="reaction-dot">♥</span>${likes} ${likes === 1 ? "little love" : "little loves"}` : "Be the first to react"}</span><span>${commentCount} comments&nbsp;&nbsp;·&nbsp;&nbsp;${repostCount} reposts</span></div>
    <div class="post-actions" ${managed ? "hidden" : ""}>
      <button class="post-action ${post.liked ? "liked" : ""}" data-action="like"><span class="action-icon">${post.liked ? "♥" : "♡"}</span>${post.liked ? "Liked" : "Like"}</button>
      <button class="post-action" data-action="focus-comment"><span class="action-icon">▱</span>Comment</button>
      <button class="post-action ${post.saved ? "liked" : ""}" data-action="save"><span class="action-icon">${post.saved ? "▣" : "♧"}</span>${post.saved ? "Saved" : "Save"}</button>
      <button class="post-action" data-action="share"><span class="action-icon">↗</span>Share</button>
      <button class="post-action ${alreadyReposted ? "liked" : ""}" data-action="repost"><span class="action-icon">↻</span>${alreadyReposted ? "Reposted" : "Repost"}</button>
    </div>
    <div class="comments" ${managed ? "hidden" : ""}><div class="comment-list">${comments}</div>
      <form class="comment-form">${avatar(currentUser().id)}<input name="comment" maxlength="240" placeholder="Write a little comment..." aria-label="Write a comment"><button type="submit" aria-label="Send comment">↗</button></form>
    </div>
  </article>`;
}

function openMemberProfile(userId) {
  if (!PEOPLE[userId]) {
    showToast("This Gather profile isn't available.");
    return;
  }
  viewedProfileUserId = userId;
  activeView = "profile";
  activeFilter = "all";
  searchTerm = "";
  document.querySelector("#search-input").value = "";
  renderFeed();
}

function renderProfilePage() {
  const userId = viewedProfileUserId || currentUser().id;
  const user = PEOPLE[userId] || currentUser();
  const isOwnProfile = userId === currentUser().id;
  const bio = isOwnProfile || user.bio_public !== false ? user.bio : "";
  const homeLocation = isOwnProfile || user.home_location_public !== false ? user.home_location : "";
  const stateLocation = isOwnProfile || user.state_location_public !== false ? user.state_location : "";
  const monthDayPublic = isOwnProfile || user.birthday_month_day_public === true || user.date_of_birth_public === true;
  const yearPublic = isOwnProfile || user.birthday_year_public === true || user.date_of_birth_public === true;
  const birthMonthDay = user.date_of_birth && monthDayPublic
    ? new Date(`${user.date_of_birth}T00:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric" })
    : "";
  const birthYear = user.date_of_birth && yearPublic ? user.date_of_birth.slice(0, 4) : "";
  const formattedBirthday = [birthMonthDay, birthYear].filter(Boolean).join(", ");
  const ownPosts = posts.filter((post) =>
    isActivePost(post) && (post.person === userId || post.repostedBy === userId)).reverse();
  document.querySelector("#profile-details").innerHTML = `
    <div class="profile-overview">
      ${avatar(userId, "profile-page-avatar")}
      <div class="profile-name-block">
        <h2>${escapeHtml(user.name)}</h2>
        <p>${ownPosts.length} ${ownPosts.length === 1 ? "post" : "posts"}</p>
      </div>
      ${isOwnProfile ? `<button id="profile-page-edit" class="primary-button" type="button" data-action="edit-profile">${activeUserId ? "Edit profile" : "Sign in to edit"}</button>` : `<button class="secondary-button" type="button" data-action="message-member" data-message-user-id="${escapeHtml(userId)}">Message</button>`}
    </div>
    ${bio ? `<p class="profile-bio">${escapeHtml(bio)}</p>` : ""}
  `;
  const coverImage = user.coverImage && /^data:image\/jpeg;base64,/.test(user.coverImage) ? user.coverImage : "";
  document.querySelector(".profile-cover").style.backgroundImage = coverImage
    ? `linear-gradient(#0001,#0001), url("${coverImage}")`
    : "";
  const details = [];
  if (homeLocation) details.push(`<div class="profile-info-row"><span aria-hidden="true">⌂</span><p><strong>Home</strong>${escapeHtml(homeLocation)}</p></div>`);
  if (stateLocation) details.push(`<div class="profile-info-row"><span aria-hidden="true">⌖</span><p><strong>State / region</strong>${escapeHtml(stateLocation)}</p></div>`);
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
  if (!activeUserId) {
    root.innerHTML = `<div class="communities-heading"><div><p class="eyebrow">FIND YOUR PEOPLE</p><h1>Pages &amp; groups</h1><p>Discover communities or create one for your people.</p></div></div><div class="empty-state"><div class="empty-icon">♧</div><strong>Sign in to explore communities</strong>Create an account or sign in to follow Pages and join Groups.<button class="primary-button" type="button" data-action="community-sign-in">Sign in or create account</button></div>`;
    return;
  }

  const community = communities.find((item) => item.id === activeCommunityId);
  if (activeCommunityId && !community) activeCommunityId = null;
  if (community) {
    const isCreator = community.creatorId === activeUserId;
    const isMember = community.memberIds.includes(activeUserId);
    const role = community.roles?.[activeUserId] || "";
    const canEdit = isCreator || role === "admin";
    const actionLabel = community.kind === "page" ? (isMember ? "Following" : "Follow Page") : (isMember ? "Joined" : "Join Group");
    const roleManager = activeCommunityRolesOpen && isCreator
      ? `<section class="community-role-manager"><h2>Manage access</h2><p>Choose admins${community.kind === "group" ? " and moderators" : ""} from this community's ${community.kind === "page" ? "followers" : "members"}.</p>
        ${community.memberIds.length ? community.memberIds.map((memberId) => {
          const member = accounts.find((account) => account.id === memberId);
          const memberName = member?.name || PEOPLE[memberId]?.name || "Gather member";
          const memberRole = community.roles?.[memberId] || "";
          return `<div class="community-role-row" data-member-id="${escapeHtml(memberId)}">
            <div><strong>${escapeHtml(memberName)}</strong><small>${memberRole ? memberRole[0].toUpperCase() + memberRole.slice(1) : "Member"}</small></div>
            <select class="community-role-select" aria-label="Role for ${escapeHtml(memberName)}">
              <option value="none" ${!memberRole ? "selected" : ""}>Member</option>
              <option value="admin" ${memberRole === "admin" ? "selected" : ""}>Admin</option>
              ${community.kind === "group" ? `<option value="moderator" ${memberRole === "moderator" ? "selected" : ""}>Moderator</option>` : ""}
            </select>
            <button class="secondary-button" type="button" data-action="save-community-role" data-community-id="${escapeHtml(community.id)}" data-member-id="${escapeHtml(memberId)}">Save</button>
          </div>`;
        }).join("") : `<p class="community-about-empty">People who follow or join this community will appear here.</p>`}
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
          <p class="community-member-count">${community.memberIds.length} ${community.kind === "page" ? "followers" : "members"} · Open to Gather members</p>
        </div>
      </section>
      ${roleManager}
    `;
    return;
  }

  const visible = communities.filter((item) => communityFilter === "all" || item.kind === communityFilter);
  const cards = visible.map((item) => {
    const isCreator = item.creatorId === activeUserId;
    const isMember = item.memberIds.includes(activeUserId);
    const role = item.roles?.[activeUserId] || "";
    const actionLabel = item.kind === "page" ? (isMember ? "Following" : "Follow") : (isMember ? "Joined" : "Join");
    return `<article class="community-card card" data-community-id="${escapeHtml(item.id)}">
      <span class="community-icon ${item.kind === "group" ? "group-icon" : ""}" aria-hidden="true">${item.kind === "page" ? "▣" : "♧"}</span>
      <span class="community-kind">${item.kind === "page" ? "PAGE" : "GROUP"}</span>
      <h2>${escapeHtml(item.name)}</h2>
      <p class="community-card-description">${escapeHtml(item.description || "A new place for people to connect.")}</p>
      <p class="community-member-count">${item.memberIds.length} ${item.kind === "page" ? "followers" : "members"}</p>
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

function renderSettingsPage() {
  const user = currentUser();
  const signedIn = Boolean(activeUserId);
  document.querySelector("#settings-account-name").textContent = signedIn ? user.name : "Not signed in";
  document.querySelector("#settings-account-email").textContent = signedIn ? user.email : "Sign in to manage your account";
  document.querySelector("#settings-account-status").textContent = signedIn ? "Demo account on this device" : "Sign in to manage your account";
  document.querySelector("#settings-password-fields").disabled = !signedIn;
  document.querySelector("#settings-security-note").textContent = signedIn
    ? "Demo account passwords are stored only in this browser."
    : "Sign in to change your password.";
  document.querySelector("#setting-browser-alerts").disabled = true;
  document.querySelector("#settings-browser-alert-note").textContent = "Live browser alerts require a Supabase connection.";
  window.GatherSettings.syncControls();
  renderPostManagement();
}

function renderPostManagement() {
  const userId = currentUser().id;
  const ownedPosts = posts.filter((post) => post.person === userId || post.repostedBy === userId);
  const archived = ownedPosts.filter((post) => post.archivedAt && !post.deletedAt);
  const binned = ownedPosts.filter((post) => post.deletedAt);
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
  return stories.filter((story) => story.userId === userId && Date.parse(story.expiresAt) > Date.now())
    .sort((first, second) => Date.parse(first.createdAt) - Date.parse(second.createdAt));
}

function storyTimeAgo(createdAt) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(createdAt)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return "Expired";
}

function renderStories() {
  const strip = document.querySelector("#story-strip");
  if (!strip) return;
  const currentId = activeUserId;
  const memberStories = stories.filter((story) => Date.parse(story.expiresAt) > Date.now());
  const userIds = [...new Set(memberStories.map((story) => story.userId))];
  strip.innerHTML = `
    <button class="story-tile story-add-tile" type="button" data-story-create>
      <span class="story-avatar-wrap">${avatar(currentId || GUEST.id)}</span>
      <span class="story-tile-label">Add story</span>
    </button>
    ${userIds.map((userId) => {
      const person = PEOPLE[userId] || UNKNOWN_PERSON;
      return `<button class="story-tile" type="button" data-story-user-id="${escapeHtml(userId)}" aria-label="View ${escapeHtml(person.name)}'s story">
        <span class="story-avatar-wrap">${avatar(userId)}</span>
        <span class="story-tile-label">${escapeHtml(person.name)}</span>
      </button>`;
    }).join("")}
  `;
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
  const person = PEOPLE[story.userId] || UNKNOWN_PERSON;
  const media = story.mediaType === "video"
    ? story.videoUrl && !story.videoMissing
      ? `<video src="${escapeHtml(story.videoUrl)}" controls playsinline aria-label="Story video"></video>`
      : `<div class="empty-state">This video isn't available in this browser.</div>`
    : `<img src="${escapeHtml(story.imageData)}" alt="Story shared by ${escapeHtml(person.name)}">`;
  const avatarHtml = avatar(story.userId);
  content.innerHTML = `<div class="story-viewer-frame">
    <div class="story-viewer-progress"><span style="width:${((storyViewerIndex + 1) / userStories.length) * 100}%"></span></div>
    <div class="story-viewer-header">${avatarHtml}<div class="story-viewer-author">${escapeHtml(person.name)}<div class="story-viewer-time">${storyTimeAgo(story.createdAt)}</div></div></div>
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

function renderFeed() {
  purgeExpiredLocalPosts();
  renderStories();
  if (activeView === "profile") {
    sessionStorage.setItem(PROFILE_VIEW_KEY, viewedProfileUserId || currentUser().id);
  } else {
    sessionStorage.removeItem(PROFILE_VIEW_KEY);
  }
  const feed = document.querySelector("#feed");
  const filtered = visiblePosts();
  if (!filtered.length) {
    const message = searchTerm ? "Try another search to find a moment." : activeView === "saved" || activeFilter === "saved" ? "Save a post and it will be waiting here." : "Check back soon for something new.";
    feed.innerHTML = `<div class="empty-state"><div class="empty-icon">✿</div><strong>It's a little quiet here</strong>${message}</div>`;
  } else {
    feed.innerHTML = filtered.map((post) => renderPost(post)).join("");
  }
  const savedCount = posts.filter((post) => isActivePost(post) && post.saved).length;
  document.querySelector("#saved-count").textContent = savedCount;
  document.querySelector("#feed-heading").textContent = searchTerm ? "Search results" : activeView === "saved" || activeFilter === "saved" ? "Saved for later" : activeView === "friends" ? "Your friends" : "From your people";
  document.querySelector("#feed-subheading").textContent = searchTerm ? `Showing matches for “${searchTerm}”` : activeView === "saved" || activeFilter === "saved" ? "The posts you've tucked away" : "The latest little moments from your friends";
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

function loadMessages() {
  try {
    const stored = JSON.parse(localStorage.getItem(MESSAGES_KEY));
    if (Array.isArray(stored)) {
      const memberIds = new Set([GUEST.id, ...accounts.map((account) => account.id)]);
      return stored.filter((message) => message && typeof message.id === "string" &&
        typeof message.sender_id === "string" && typeof message.recipient_id === "string" &&
        typeof message.body === "string" && typeof message.created_at === "string" &&
        memberIds.has(message.sender_id) && memberIds.has(message.recipient_id));
    }
  } catch (error) {
    console.warn("Could not load Gather messages.", error);
  }
  return [];
}

function persistMessages() {
  try {
    localStorage.setItem(MESSAGES_KEY, JSON.stringify(messages));
    return true;
  } catch (error) {
    console.warn("Could not save Gather messages.", error);
    showToast("Your browser couldn't save this message.");
    return false;
  }
}

function messagePeerId(message) {
  return message.sender_id === currentUser().id ? message.recipient_id : message.sender_id;
}

function messageTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function renderUnreadMessageBadge() {
  const unreadCount = messages.filter((message) =>
    message.recipient_id === currentUser().id && !message.read_at).length;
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
  const query = document.querySelector("#message-recipient-search").value.trim().toLowerCase();
  const candidates = accounts
    .map((account) => PEOPLE[account.id])
    .filter((person) => person && person.id !== currentUser().id && person.name.toLowerCase().includes(query))
    .sort((left, right) => left.name.localeCompare(right.name));
  results.hidden = false;
  results.innerHTML = candidates.length
    ? candidates.map((person) => `
      <button class="message-contact-row" type="button" data-message-user-id="${escapeHtml(person.id)}">
        ${avatar(person.id)}
        <span class="message-contact-copy"><strong>${escapeHtml(person.name)}</strong><small>Start a conversation</small></span>
      </button>`).join("")
    : `<p class="message-list-empty">No members match that name.</p>`;
}

function renderMessagesPage() {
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
      const person = PEOPLE[peerId] || { name: "Gather member" };
      const unreadCount = messages.filter((message) =>
        message.sender_id === peerId && message.recipient_id === currentUser().id && !message.read_at).length;
      return `<button class="message-contact-row ${activeMessageUserId === peerId ? "selected" : ""}" type="button" data-message-user-id="${escapeHtml(peerId)}">
        ${avatar(peerId)}
        <span class="message-contact-copy"><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml(latest.body)}</small></span>
        ${unreadCount ? `<span class="message-unread-count">${unreadCount > 99 ? "99+" : unreadCount}</span>` : ""}
      </button>`;
    }).join("")
    : `<p class="message-list-empty">No conversations yet. Find someone above to say hello.</p>`;

  const conversation = document.querySelector("#message-conversation");
  const person = activeMessageUserId ? PEOPLE[activeMessageUserId] : null;
  if (!person) {
    conversation.innerHTML = `<div class="message-conversation-empty"><div><strong>Your conversations</strong>Choose a conversation or start a new one with someone in Gather.</div></div>`;
    return;
  }
  const thread = messages.filter((message) =>
    (message.sender_id === currentUser().id && message.recipient_id === activeMessageUserId) ||
    (message.sender_id === activeMessageUserId && message.recipient_id === currentUser().id))
    .sort((left, right) => new Date(left.created_at) - new Date(right.created_at));
  conversation.innerHTML = `
    <header class="message-conversation-header">${avatar(activeMessageUserId)}<div><strong>${escapeHtml(person.name)}</strong><small>Private conversation</small></div></header>
    <div class="message-list">${thread.length ? thread.map((message) => `
      <div class="message-bubble ${message.sender_id === currentUser().id ? "own" : ""}">
        ${escapeHtml(message.body)}<time class="message-time">${escapeHtml(messageTime(message.created_at))}</time>
      </div>`).join("") : `<div class="message-conversation-empty"><div><strong>Say hello to ${escapeHtml(person.name)}</strong>Your messages are private between the two of you.</div></div>`}
    </div>
    <form id="message-compose-form" class="message-compose-form">
      <textarea name="body" maxlength="2000" rows="1" placeholder="Write a message..." aria-label="Write a message" required></textarea>
      <button class="primary-button" type="submit">Send <span>↗</span></button>
    </form>`;
  const messageList = conversation.querySelector(".message-list");
  messageList.scrollTop = messageList.scrollHeight;
}

function openMessageConversation(userId) {
  if (!PEOPLE[userId] || userId === currentUser().id) return;
  activeMessageUserId = userId;
  messageSearchOpen = false;
  document.querySelector("#message-recipient-search").value = "";
  activeView = "messages";
  activeFilter = "all";
  searchTerm = "";
  document.querySelector("#search-input").value = "";
  renderFeed();
  markLocalMessagesRead(userId);
  document.querySelector("#message-compose-form")?.elements.body.focus();
}

function markLocalMessagesRead(peerId) {
  const unread = messages.filter((message) =>
    message.sender_id === peerId && message.recipient_id === currentUser().id && !message.read_at);
  if (!unread.length) return;
  const readAt = new Date().toISOString();
  unread.forEach((message) => { message.read_at = readAt; });
  if (persistMessages()) renderFeed();
}

function sendLocalMessage(event) {
  event.preventDefault();
  const body = event.target.elements.body.value.trim();
  if (!activeMessageUserId || !body || body.length > 2000) return;
  const message = {
    id: `message-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    sender_id: currentUser().id,
    recipient_id: activeMessageUserId,
    body,
    created_at: new Date().toISOString(),
    read_at: null,
  };
  messages.push(message);
  if (!persistMessages()) {
    messages.pop();
    return;
  }
  renderFeed();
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

document.querySelector("#page-eyebrow").textContent = new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "long", day: "numeric",
}).format(new Date()).toUpperCase();
document.querySelector("#copyright-year").textContent = new Date().getFullYear();

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function openAccountDialog() {
  const dialog = document.querySelector("#account-dialog");
  const signedIn = Boolean(activeUserId);
  document.querySelector("#auth-view").hidden = signedIn;
  document.querySelector("#profile-view").hidden = !signedIn;
  if (signedIn) {
    const form = document.querySelector("#profile-form");
    const user = currentUser();
    form.elements.name.value = currentUser().name;
    form.elements.email.value = user.email;
    form.elements.bio.value = user.bio || "";
    form.elements.home_location.value = user.home_location || "";
    form.elements.state_location.value = user.state_location || "";
    form.elements.date_of_birth.value = user.date_of_birth || "";
    form.elements.bio_public.checked = user.bio_public !== false;
    form.elements.home_location_public.checked = user.home_location_public !== false;
    form.elements.state_location_public.checked = user.state_location_public !== false;
    form.elements.birthday_month_day_public.checked = user.birthday_month_day_public === true || user.date_of_birth_public === true;
    form.elements.birthday_year_public.checked = user.birthday_year_public === true || user.date_of_birth_public === true;
    pendingProfileImageData = "";
    pendingCoverImageData = "";
    removeProfileImage = false;
    removeCoverPhoto = false;
    document.querySelector("#profile-picture-input").value = "";
    document.querySelector("#cover-photo-input").value = "";
    document.querySelector("#remove-profile-picture").hidden = !user.profileImage;
    document.querySelector("#remove-cover-photo").hidden = !user.coverImage;
    showProfilePicturePreview(user.profileImage || "");
    showCoverPhotoPreview(user.coverImage || "");
  }
  dialog.showModal();
}

function showProfilePicturePreview(imageData) {
  const preview = document.querySelector("#profile-picture-preview");
  const safeImage = imageData && /^data:image\/jpeg;base64,/.test(imageData) ? imageData : "";
  preview.innerHTML = safeImage ? `<img src="${escapeHtml(safeImage)}" alt="">` : escapeHtml(initialsFor(currentUser().name));
}

function showCoverPhotoPreview(imageData) {
  const preview = document.querySelector("#cover-photo-preview");
  const safeImage = imageData && /^data:image\/jpeg;base64,/.test(imageData) ? imageData : "";
  preview.textContent = safeImage ? "" : "Cover photo preview";
  preview.style.backgroundImage = safeImage ? `url("${safeImage}")` : "";
}

function showAuthMode(mode) {
  const signup = mode === "signup";
  document.querySelector("#signup-form").hidden = !signup;
  document.querySelector("#signin-form").hidden = signup;
  document.querySelector("#auth-heading").textContent = signup ? "Welcome to Gather" : "Welcome back";
  document.querySelector(".dialog-description").textContent = signup ? "Create an account to make this space yours." : "Sign in to pick up where you left off.";
  document.querySelectorAll(".auth-tab").forEach((tab) => tab.classList.toggle("selected", tab.dataset.authMode === mode));
}

async function hashPassword(password, salt) {
  if (!window.crypto?.subtle) throw new Error("Secure password hashing isn't available in this browser context.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(salt.match(/.{2}/g), (byte) => parseInt(byte, 16)), iterations: 120000,
  }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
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

function expandComposer() {
  const composer = document.querySelector(".composer");
  composer.classList.add("expanded");
  document.querySelector("#post-text").focus();
}

function postShareUrl(post) {
  const url = new URL(window.location.href);
  url.hash = `post=${encodeURIComponent(post.id)}`;
  return url.toString();
}

async function sharePost(post) {
  const person = PEOPLE[post.person] || UNKNOWN_PERSON;
  const url = postShareUrl(post);
  if (navigator.share) {
    try {
      await navigator.share({ title: "Gather", text: `${person.name} shared a post on Gather.`, url });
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
  const post = posts.find((item) => item.id === card?.dataset.postId);
  if (!post) return;
  switch (button.dataset.action) {
    case "like":
      post.liked = !post.liked;
      post.likes = Math.max(0, (Number(post.likes) || 0) + (post.liked ? 1 : -1));
      persistPosts();
      renderFeed();
      break;
    case "save":
      post.saved = !post.saved;
      persistPosts();
      renderFeed();
      showToast(post.saved ? "Saved for a quieter moment." : "Removed from your saved posts.");
      break;
    case "focus-comment":
      card.querySelector('input[name="comment"]').focus();
      break;
    case "share":
      await sharePost(post);
      break;
    case "repost": {
      const sourcePostId = post.repostOf || post.id;
      const existing = posts.find((item) => item.repostOf === sourcePostId && item.repostedBy === currentUser().id);
      if (existing) {
        posts = posts.filter((item) => item.id !== existing.id);
        removeUnusedLocalVideos([existing.videoId]);
        showToast("Repost removed.");
      } else {
        posts.push({
          ...post, id: `repost-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, repostOf: sourcePostId,
          repostedBy: currentUser().id, comments: [], liked: false, saved: false, likes: 0,
        });
        showToast("Post reposted.");
      }
      persistPosts();
      renderFeed();
      break;
    }
    case "undo-repost": {
      const sourcePostId = post.repostOf || post.id;
      const removedVideoIds = posts
        .filter((item) => item.repostOf === sourcePostId && item.repostedBy === currentUser().id)
        .map((item) => item.videoId);
      posts = posts.filter((item) => !(item.repostOf === sourcePostId && item.repostedBy === currentUser().id));
      removeUnusedLocalVideos(removedVideoIds);
      persistPosts();
      renderFeed();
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
    case "edit-comment": {
      const comment = button.closest(".comment-item");
      comment.querySelector(".comment-bubble").hidden = true;
      comment.querySelector(".comment-controls").hidden = true;
      comment.querySelector(".comment-edit-form").hidden = false;
      comment.querySelector("textarea").focus();
      break;
    }
    case "cancel-comment-edit":
      renderFeed();
      break;
    case "edit":
      card.querySelector(".post-copy").hidden = true;
      card.querySelector(".post-image")?.setAttribute("hidden", "");
      card.querySelector(".post-edit-form").hidden = false;
      card.querySelector('[name="edit-text"]').focus();
      break;
    case "cancel-edit":
      clearPendingEditVideo(card.querySelector(".post-edit-form"));
      renderFeed();
      break;
    case "remove-image":
      clearPendingEditVideo(card.querySelector(".post-edit-form"));
      card.querySelector(".post-edit-form").dataset.removeImage = "true";
      delete card.querySelector(".post-edit-form").dataset.editImageData;
      card.querySelector(".edit-image-preview")?.replaceChildren();
      card.querySelector(".post-image")?.remove();
      button.remove();
      break;
    case "archive-post":
      post.archivedAt = new Date().toISOString();
      delete post.deletedAt;
      persistPosts();
      renderFeed();
      showToast("Your post was moved to Archive.");
      break;
    case "move-to-bin":
    case "delete":
      if (window.confirm("Move this post to Bin? You can restore it for 30 days.")) {
        post.deletedAt = new Date().toISOString();
        delete post.archivedAt;
        persistPosts();
        renderFeed();
        showToast("Your post was moved to Bin.");
      }
      break;
    case "restore-post":
      delete post.deletedAt;
      delete post.archivedAt;
      persistPosts();
      renderFeed();
      showToast("Your post was restored.");
      break;
    case "permanent-delete":
      if (window.confirm("Permanently delete this post? This can't be undone.")) {
        const videoId = post.videoId;
        posts = posts.filter((item) => item.id !== post.id);
        removeUnusedLocalVideos([videoId]);
        persistPosts();
        renderFeed();
        showToast("Your post was permanently deleted.");
      }
      break;
    case "menu":
      showToast("Thanks for helping keep Gather kind.");
      break;
    default:
      break;
  }
}

document.querySelector("#post-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const textarea = document.querySelector("#post-text");
  const text = textarea.value.trim();
  if (!text && !pendingImageData && !pendingVideoFile) {
    textarea.focus();
    showToast("Add a little text or choose a photo or video before sharing.");
    return;
  }
  let videoId = "";
  try {
    if (pendingVideoFile) videoId = await saveLocalVideo(pendingVideoFile);
  } catch (error) {
    console.error("Could not save the Gather video.", error);
    showToast(error.message || "Your video couldn't be saved in this browser.");
    return;
  }
  const post = {
    id: `post-${Date.now()}`, person: currentUser().id, time: "just now", text,
    ...(videoId
      ? { videoId, videoUrl: pendingVideoPreviewUrl, mediaType: "video" }
      : pendingImageData ? { imageData: pendingImageData, mediaType: "image" } : {}),
    liked: false, saved: false, comments: [], likes: 0, shares: 0,
  };
  posts.push(post);
  if (videoId) localVideoObjectUrls.set(videoId, pendingVideoPreviewUrl);
  persistPosts();
  textarea.value = "";
  pendingImageData = "";
  pendingVideoFile = null;
  pendingVideoPreviewUrl = "";
  document.querySelector("#post-image").value = "";
  document.querySelector("#image-preview").hidden = true;
  document.querySelector("#image-preview").innerHTML = "";
  document.querySelector("#char-count").textContent = "0 / 5000";
  document.querySelector(".composer").classList.remove("expanded");
  activeView = "feed";
  activeFilter = "all";
  document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === "all"));
  renderFeed();
  showToast("Your little moment is out there.");
});
document.querySelector("#story-strip").addEventListener("click", (event) => {
  if (event.target.closest("[data-story-create]")) {
    if (!activeUserId) {
      openAccountDialog();
      showToast("Sign in or create an account to add a story.");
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
  if (!activeUserId) {
    document.querySelector("#story-create-dialog").close();
    openAccountDialog();
    showToast("Sign in or create an account to add a story.");
    return;
  }
  const form = event.currentTarget;
  const file = form.elements.media.files[0];
  if (!file) {
    showToast("Choose a photo or video to share.");
    return;
  }
  let videoId = "";
  try {
    const story = {
      id: `story-${crypto.randomUUID()}`,
      userId: activeUserId,
      mediaType: file.type.startsWith("video/") ? "video" : "image",
      caption: form.elements.caption.value.trim(),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + STORY_RETENTION_MS).toISOString(),
    };
    if (story.mediaType === "video") {
      await window.GatherMedia.validateVideoFile(file);
      videoId = await saveLocalVideo(file);
      story.videoId = videoId;
      story.videoUrl = URL.createObjectURL(file);
      localVideoObjectUrls.set(videoId, story.videoUrl);
    } else {
      story.imageData = await imageToDataUrl(file);
    }
    stories.unshift(story);
    if (!persistStories()) {
      stories = stories.filter((item) => item.id !== story.id);
      if (videoId) removeUnusedLocalVideos([videoId]);
      return;
    }
    form.reset();
    document.querySelector("#story-create-dialog").close();
    renderFeed();
    showToast("Your story is live for 24 hours.");
  } catch (error) {
    if (videoId) removeUnusedLocalVideos([videoId]);
    console.error("Could not share a Gather story.", error);
    showToast(error.message || "Your story couldn't be shared.");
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

document.querySelector("#post-text").addEventListener("input", (event) => {
  document.querySelector("#char-count").textContent = `${event.target.value.length} / 5000`;
});
document.querySelector("#composer-prompt").addEventListener("click", expandComposer);
document.querySelectorAll(".composer-actions button").forEach((button) => {
  button.addEventListener("click", () => {
    expandComposer();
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
    showToast(error.message || "That media couldn't be opened.");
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
  const button = event.target.closest("[data-action]");
  if (button) void handlePostAction(button);
});
document.addEventListener("change", async (event) => {
  if (!event.target.closest("#feed, #profile-posts, #settings-archive-posts, #settings-bin-posts")) return;
  if (!event.target.matches('[name="edit-image"]') || !event.target.files[0]) return;
  const form = event.target.closest(".post-edit-form");
  const file = event.target.files[0];
  try {
    if (file.type.startsWith("video/")) {
      await window.GatherMedia.validateVideoFile(file);
      clearPendingEditVideo(form);
      const previewUrl = URL.createObjectURL(file);
      pendingEditVideoFiles.set(form, { file, previewUrl });
      form.dataset.editVideoPreviewUrl = previewUrl;
      form.dataset.editMediaType = "video";
      delete form.dataset.editImageData;
      form.querySelector(".edit-image-preview").innerHTML = `<video src="${escapeHtml(previewUrl)}" controls muted playsinline aria-label="Replacement video preview"></video>`;
    } else {
      const imageData = await imageToDataUrl(file);
      clearPendingEditVideo(form);
      form.dataset.editImageData = imageData;
      form.dataset.editMediaType = "image";
      form.querySelector(".edit-image-preview").innerHTML = `<img src="${escapeHtml(imageData)}" alt="Replacement photo preview">`;
    }
    form.dataset.removeImage = "false";
  } catch (error) {
    showToast(error.message || "That media couldn't be opened.");
    event.target.value = "";
  }
});
document.addEventListener("submit", async (event) => {
  if (!event.target.closest("#feed, #profile-posts, #settings-archive-posts, #settings-bin-posts")) return;
  if (event.target.matches(".post-edit-form")) {
    event.preventDefault();
    const card = event.target.closest("[data-post-id]");
    const post = posts.find((item) => item.id === card?.dataset.postId);
    if (!post || post.person !== currentUser().id) return;
    const form = event.target;
    const text = form.elements["edit-text"].value.trim();
    const videoSelection = pendingEditVideoFiles.get(form);
    const keepsMedia = (post.imageData || post.videoId) && form.dataset.removeImage !== "true";
    if (!text && !keepsMedia && !form.dataset.editImageData && !videoSelection) {
      showToast("Add some text or a photo or video before saving.");
      return;
    }
    const oldVideoId = post.videoId;
    let newVideoId = "";
    try {
      if (videoSelection) newVideoId = await saveLocalVideo(videoSelection.file);
    } catch (error) {
      console.error("Could not save the edited Gather video.", error);
      showToast(error.message || "Your video couldn't be saved in this browser.");
      return;
    }
    post.text = text;
    if (form.dataset.removeImage === "true" || form.dataset.editImageData || videoSelection) {
      delete post.imageData;
      delete post.image;
      delete post.imageLabel;
      delete post.videoId;
      delete post.videoUrl;
      delete post.mediaType;
    }
    if (videoSelection) {
      post.videoId = newVideoId;
      post.videoUrl = videoSelection.previewUrl;
      post.mediaType = "video";
      localVideoObjectUrls.set(newVideoId, videoSelection.previewUrl);
    } else if (form.dataset.editImageData) {
      post.imageData = form.dataset.editImageData;
      post.mediaType = "image";
    }
    post.time = "edited just now";
    if (videoSelection) {
      pendingEditVideoFiles.delete(form);
      delete form.dataset.editVideoPreviewUrl;
    } else {
      clearPendingEditVideo(form);
    }
    if (oldVideoId && oldVideoId !== newVideoId) removeUnusedLocalVideos([oldVideoId]);
    persistPosts();
    renderFeed();
    showToast("Your post was updated.");
    return;
  }
  if (event.target.matches(".comment-edit-form")) {
    event.preventDefault();
    const commentItem = event.target.closest(".comment-item");
    const post = posts.find((item) => item.id === event.target.closest("[data-post-id]")?.dataset.postId);
    const comment = post && findComment(post.comments, commentItem.dataset.commentId);
    const text = event.target.elements["edit-comment"].value.trim();
    if (!comment || !text) {
      showToast("A comment can't be empty.");
      return;
    }
    comment.text = text;
    persistPosts();
    renderFeed();
    showToast("Your comment was updated.");
    return;
  }
  if (event.target.matches(".comment-reply-form")) {
    event.preventDefault();
    const form = event.target;
    const post = posts.find((item) => item.id === form.closest("[data-post-id]")?.dataset.postId);
    const parent = post && findComment(post.comments, form.closest(".comment-item").dataset.commentId);
    const text = form.elements.reply.value.trim();
    if (!post || !parent || !text) {
      if (!text) showToast("A reply can't be empty.");
      return;
    }
    parent.replies.push({ id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, person: currentUser().id, text, replies: [] });
    persistPosts();
    renderFeed();
    showToast("Your reply was shared.");
    return;
  }
  if (!event.target.matches(".comment-form")) return;
  event.preventDefault();
  const card = event.target.closest("[data-post-id]");
  const post = posts.find((item) => item.id === card?.dataset.postId);
  const input = event.target.elements.comment;
  const text = input.value.trim();
  if (!post || !text) return;
  post.comments.push({ id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, person: currentUser().id, text, replies: [] });
  persistPosts();
  renderFeed();
  const newCard = document.querySelector(`[data-post-id="${CSS.escape(post.id)}"]`);
  newCard?.querySelector('input[name="comment"]')?.focus();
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
    if (activeView === "communities") {
      activeCommunityId = null;
      activeCommunityRolesOpen = false;
    }
    if (activeView === "profile") viewedProfileUserId = currentUser().id;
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
});
document.querySelector("#messages-new-button").addEventListener("click", () => {
  messageSearchOpen = true;
  renderMessageRecipientResults();
  document.querySelector("#message-recipient-search").focus();
});
document.querySelector("#message-recipient-search").addEventListener("input", () => {
  messageSearchOpen = true;
  renderMessageRecipientResults();
});
document.querySelector("#messages-page").addEventListener("click", (event) => {
  const memberButton = event.target.closest("[data-message-user-id]");
  if (memberButton) {
    openMessageConversation(memberButton.dataset.messageUserId);
    return;
  }
});
document.querySelector("#messages-page").addEventListener("submit", (event) => {
  if (event.target.matches("#message-compose-form")) sendLocalMessage(event);
});
window.addEventListener("storage", (event) => {
  if (event.key === STORIES_KEY) {
    stories = loadStories();
    purgeExpiredLocalStories();
    renderStories();
    if (document.querySelector("#story-viewer-dialog").open) renderStoryViewer();
  }
  if (event.key === MESSAGES_KEY) {
    messages = loadMessages();
    if (activeView === "messages") renderMessagesPage();
    renderUnreadMessageBadge();
  }
});
document.querySelector("#communities-page").addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const community = communities.find((item) => item.id === button.dataset.communityId);
  switch (button.dataset.action) {
    case "community-sign-in":
      openAccountDialog();
      break;
    case "create-community":
      if (!activeUserId) {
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
      if (!community || (community.creatorId !== activeUserId && community.roles?.[activeUserId] !== "admin")) return;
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
      renderCommunities();
      break;
    case "open-community":
      activeCommunityId = community?.id || null;
      activeCommunityRolesOpen = false;
      renderCommunities();
      break;
    case "back-communities":
      activeCommunityId = null;
      activeCommunityRolesOpen = false;
      renderCommunities();
      break;
    case "manage-community-roles":
      if (!community || community.creatorId !== activeUserId) return;
      activeCommunityRolesOpen = !activeCommunityRolesOpen;
      renderCommunities();
      break;
    case "save-community-role": {
      if (!community || community.creatorId !== activeUserId) return;
      const row = button.closest(".community-role-row");
      const memberId = button.dataset.memberId;
      const nextRole = row.querySelector(".community-role-select").value;
      community.roles = community.roles || {};
      const previousRole = community.roles[memberId];
      if (nextRole === "none") delete community.roles[memberId];
      else community.roles[memberId] = nextRole;
      if (!persistCommunities()) {
        if (previousRole) community.roles[memberId] = previousRole;
        else delete community.roles[memberId];
        return;
      }
      renderCommunities();
      showToast(nextRole === "none" ? "Community access updated." : `${nextRole === "admin" ? "Admin" : "Moderator"} access granted.`);
      break;
    }
    case "toggle-membership":
      if (!community || !activeUserId || community.creatorId === activeUserId) return;
      {
        const memberIndex = community.memberIds.indexOf(activeUserId);
        const wasMember = memberIndex !== -1;
        const previousRole = community.roles?.[activeUserId];
        if (wasMember) community.memberIds.splice(memberIndex, 1);
        else community.memberIds.push(activeUserId);
        if (wasMember && community.roles) delete community.roles[activeUserId];
        if (!persistCommunities()) {
          if (wasMember) community.memberIds.splice(memberIndex, 0, activeUserId);
          else community.memberIds.pop();
          if (previousRole) {
            community.roles = community.roles || {};
            community.roles[activeUserId] = previousRole;
          }
          return;
        }
        renderCommunities();
        showToast(wasMember ? "You left the community." : `You joined ${community.kind === "page" ? "the Page" : "the Group"}.`);
      }
      break;
    default:
      break;
  }
});
document.querySelector("#community-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!activeUserId) {
    showToast("Sign in or create an account to make a Page or Group.");
    document.querySelector("#community-dialog").close();
    openAccountDialog();
    return;
  }
  const form = event.currentTarget;
  const name = form.elements.name.value.trim();
  if (!name) {
    showToast("Add a name for your community.");
    return;
  }
  if (editingCommunityId) {
    const community = communities.find((item) => item.id === editingCommunityId);
    if (!community || (community.creatorId !== activeUserId && community.roles?.[activeUserId] !== "admin")) {
      showToast("You don't have permission to edit this community.");
      return;
    }
    const previous = { name: community.name, description: community.description };
    community.name = name;
    community.description = form.elements.description.value.trim();
    if (!persistCommunities()) {
      Object.assign(community, previous);
      return;
    }
    editingCommunityId = null;
    document.querySelector("#community-dialog").close();
    renderCommunities();
    showToast("Community details updated.");
    return;
  }
  const community = {
    id: `community-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    creatorId: activeUserId,
    kind: pendingCommunityKind,
    name,
    description: form.elements.description.value.trim(),
    memberIds: [],
    roles: {},
  };
  communities.unshift(community);
  if (!persistCommunities()) {
    communities.shift();
    return;
  }
  activeCommunityId = community.id;
  document.querySelector("#community-dialog").close();
  renderCommunities();
  showToast(`${community.kind === "page" ? "Your Page" : "Your Group"} was created.`);
});
document.querySelector("#community-dialog-close").addEventListener("click", () => document.querySelector("#community-dialog").close());
document.querySelector("#community-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
document.querySelector("#search-input").addEventListener("input", (event) => {
  searchTerm = event.target.value.trim();
  activeView = "feed";
  activeFilter = "all";
  document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("selected", item.dataset.filter === "all"));
  renderFeed();
});
document.querySelector("#account-button").addEventListener("click", openAccountDialog);
document.addEventListener("click", (event) => {
  const profileLink = event.target.closest("[data-user-profile-id]");
  if (profileLink) openMemberProfile(profileLink.dataset.userProfileId);
});
document.querySelector("#profile-page").addEventListener("click", (event) => {
  const messageButton = event.target.closest("[data-action='message-member']");
  if (messageButton) {
    openMessageConversation(messageButton.dataset.messageUserId);
    return;
  }
  if (event.target.closest("#profile-page-edit")) {
    openAccountDialog();
    if (!activeUserId) showToast("Sign in or create an account to edit your profile.");
  }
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
  const email = form.elements.email.value.trim().toLowerCase();
  const password = form.elements.password.value;
  if (accounts.some((account) => account.email.toLowerCase() === email)) {
    showToast("An account with that email already exists on this device.");
    return;
  }
  try {
    const salt = randomSalt();
    const passwordHash = await hashPassword(password, salt);
    const account = {
      id: `user-${Date.now()}-${salt.slice(0, 8)}`, name, email, bio: "", salt, passwordHash,
      createdAt: new Date().toISOString(),
    };
    accounts.push(account);
    if (!persistAccounts()) {
      accounts.pop();
      return;
    }
    activeUserId = account.id;
    localStorage.setItem(SESSION_KEY, activeUserId);
    refreshIdentity();
    renderFeed();
    form.reset();
    document.querySelector("#account-dialog").close();
    showToast(`Welcome to Gather, ${name.split(/\s+/)[0]}!`);
  } catch (error) {
    console.error("Could not create the Gather account.", error);
    showToast(error.message || "Your account couldn't be created.");
  }
});
document.querySelector("#signin-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const email = form.elements.email.value.trim().toLowerCase();
  const password = form.elements.password.value;
  const account = accounts.find((item) => item.email.toLowerCase() === email);
  if (!account) {
    showToast("No account with that email exists on this device.");
    return;
  }
  try {
    if (await hashPassword(password, account.salt) !== account.passwordHash) {
      showToast("That password doesn't match this account.");
      return;
    }
    activeUserId = account.id;
    localStorage.setItem(SESSION_KEY, activeUserId);
    refreshIdentity();
    renderFeed();
    form.reset();
    document.querySelector("#account-dialog").close();
    showToast(`Welcome back, ${account.name.split(/\s+/)[0]}!`);
  } catch (error) {
    console.error("Could not sign in to Gather.", error);
    showToast(error.message || "Sign in couldn't be completed.");
  }
});
document.querySelector("#profile-picture-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    pendingProfileImageData = await imageToDataUrl(file);
    removeProfileImage = false;
    showProfilePicturePreview(pendingProfileImageData);
    document.querySelector("#remove-profile-picture").hidden = false;
  } catch (error) {
    showToast(error.message || "That profile picture couldn't be opened.");
    event.target.value = "";
  }
});
document.querySelector("#remove-profile-picture").addEventListener("click", () => {
  pendingProfileImageData = "";
  removeProfileImage = true;
  document.querySelector("#profile-picture-input").value = "";
  document.querySelector("#remove-profile-picture").hidden = true;
  showProfilePicturePreview("");
});
document.querySelector("#cover-photo-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    pendingCoverImageData = await imageToDataUrl(file);
    removeCoverPhoto = false;
    showCoverPhotoPreview(pendingCoverImageData);
    document.querySelector("#remove-cover-photo").hidden = false;
  } catch (error) {
    showToast(error.message || "That cover photo couldn't be opened.");
    event.target.value = "";
  }
});
document.querySelector("#remove-cover-photo").addEventListener("click", () => {
  pendingCoverImageData = "";
  removeCoverPhoto = true;
  document.querySelector("#cover-photo-input").value = "";
  document.querySelector("#remove-cover-photo").hidden = true;
  showCoverPhotoPreview("");
});
document.querySelector("#profile-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const user = currentUser();
  const name = form.elements.name.value.trim();
  const email = form.elements.email.value.trim().toLowerCase();
  const bio = form.elements.bio.value.trim();
  const home_location = form.elements.home_location.value.trim();
  const state_location = form.elements.state_location.value.trim();
  const date_of_birth = form.elements.date_of_birth.value;
  const bio_public = form.elements.bio_public.checked;
  const home_location_public = form.elements.home_location_public.checked;
  const state_location_public = form.elements.state_location_public.checked;
  const birthday_month_day_public = form.elements.birthday_month_day_public.checked;
  const birthday_year_public = form.elements.birthday_year_public.checked;
  if (accounts.some((account) => account.id !== user.id && account.email.toLowerCase() === email)) {
    showToast("Another account on this device already uses that email.");
    return;
  }
  if (date_of_birth && date_of_birth > new Date().toISOString().slice(0, 10)) {
    showToast("Date of birth can't be in the future.");
    return;
  }
  const previous = {
    name: user.name, email: user.email, bio: user.bio, home_location: user.home_location,
    state_location: user.state_location, date_of_birth: user.date_of_birth,
    bio_public: user.bio_public, home_location_public: user.home_location_public,
    state_location_public: user.state_location_public,
    birthday_month_day_public: user.birthday_month_day_public,
    birthday_year_public: user.birthday_year_public,
    date_of_birth_public: user.date_of_birth_public,
    profileImage: user.profileImage, coverImage: user.coverImage,
  };
  const profileImage = removeProfileImage ? "" : pendingProfileImageData || user.profileImage || "";
  const coverImage = removeCoverPhoto ? "" : pendingCoverImageData || user.coverImage || "";
  Object.assign(user, {
    name, email, bio, home_location, state_location, date_of_birth, bio_public,
    home_location_public, state_location_public, birthday_month_day_public,
    birthday_year_public, profileImage, coverImage,
  });
  delete user.date_of_birth_public;
  if (!persistAccounts()) {
    Object.assign(user, previous);
    return;
  }
  pendingProfileImageData = "";
  pendingCoverImageData = "";
  removeProfileImage = false;
  removeCoverPhoto = false;
  refreshIdentity();
  renderFeed();
  document.querySelector("#account-dialog").close();
  showToast("Your profile was updated.");
});
document.querySelector("#open-settings-button").addEventListener("click", () => {
  document.querySelector("#account-dialog").close();
  activeView = "settings";
  activeFilter = "all";
  searchTerm = "";
  document.querySelector("#search-input").value = "";
  renderFeed();
});
document.querySelector("#settings-page").addEventListener("click", (event) => {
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
  if (event.target.closest('[data-settings-action="edit-profile"]')) openAccountDialog();
  if (event.target.closest('[data-settings-action="clear-bin"]')) {
    const userId = currentUser().id;
    const binned = posts.filter((post) =>
      post.deletedAt && (post.person === userId || post.repostedBy === userId));
    if (!binned.length || !window.confirm(`Permanently delete all ${binned.length} posts in Bin? This can't be undone.`)) return;
    const binnedIds = new Set(binned.map((post) => post.id));
    const binnedVideoIds = binned.map((post) => post.videoId);
    posts = posts.filter((post) => !binnedIds.has(post.id));
    removeUnusedLocalVideos(binnedVideoIds);
    persistPosts();
    renderFeed();
    showToast("Bin cleared.");
  }
});
document.querySelector("#settings-page").addEventListener("change", (event) => {
  const control = event.target;
  if (!control.dataset.preference) return;
  try {
    const preferenceValue = control.dataset.preference === "theme"
      ? control.checked ? "dark" : "light"
      : control.type === "checkbox" ? control.checked : control.value;
    window.GatherSettings.set(control.dataset.preference, preferenceValue);
    renderUnreadMessageBadge();
  } catch (error) {
    console.error("Could not save Gather settings.", error);
    showToast(error.message || "Your setting couldn't be saved.");
    window.GatherSettings.syncControls();
  }
});
document.querySelector("#settings-password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeUserId) {
    showToast("Sign in to change your password.");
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
  const user = currentUser();
  try {
    if (await hashPassword(currentPassword, user.salt) !== user.passwordHash) {
      showToast("Your current password doesn't match.");
      return;
    }
    const previous = { salt: user.salt, passwordHash: user.passwordHash };
    const salt = randomSalt();
    Object.assign(user, { salt, passwordHash: await hashPassword(newPassword, salt) });
    if (!persistAccounts()) {
      Object.assign(user, previous);
      return;
    }
    form.reset();
    showToast("Your password was updated.");
  } catch (error) {
    console.error("Could not update the Gather password.", error);
    showToast(error.message || "Your password couldn't be updated.");
  }
});
document.querySelector("#signout-button").addEventListener("click", () => {
  activeUserId = null;
  localStorage.removeItem(SESSION_KEY);
  refreshIdentity();
  renderFeed();
  document.querySelector("#account-dialog").close();
  showToast("You've signed out.");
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
  if (event.key === "Escape") document.activeElement.blur();
});

refreshIdentity();
showAuthMode("signup");
renderFeed();
void hydrateLocalVideos();
}
