window.GatherMedia = {
  async validateVideoFile(file) {
    const allowedTypes = ["video/mp4", "video/webm"];
    if (!allowedTypes.includes(file.type)) {
      throw new Error("Choose an MP4 or WebM video.");
    }
    if (file.size > 50 * 1024 * 1024) {
      throw new Error("Videos must be 50 MB or smaller.");
    }

    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    try {
      const duration = await new Promise((resolve, reject) => {
        video.addEventListener("loadedmetadata", () => resolve(video.duration), { once: true });
        video.addEventListener("error", () => reject(new Error("That video couldn't be opened.")), { once: true });
        video.src = objectUrl;
      });
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error("That video doesn't have valid playback details.");
      }
      if (duration > 60) {
        throw new Error("Videos must be 60 seconds or shorter.");
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute("src");
      video.load();
    }
  },
};
