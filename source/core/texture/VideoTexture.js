import {Texture, LinearFilter, RGBAFormat} from "three";
import {Video} from "../resources/Video.js";

/**
 * Video texture, uses a video DOM element instead of a img element.
 * 
 * VideoTexture also provides methods for playback control.
 * 
 * @class VideoTexture
 * @extends {Texture}
 * @module Textures
 * @param {Video} video
 * @param {number} mapping
 * @param {number} wrapS
 * @param {number} wrapT
 * @param {number} type
 * @param {number} anisotropy
 */
class VideoTexture extends Texture
{
	constructor(video, mapping, wrapS, wrapT, type, anisotropy)
	{
		super(document.createElement("video"), mapping, wrapS, wrapT, LinearFilter, LinearFilter, RGBAFormat, type, anisotropy);

		this.isVideoTexture = true;
		this.disposed = false;
		this.generateMipmaps = false;

		this.name = "video";
		this.category = "Video";

		/**
		 * If true the video starts playing automatically.
		 *
		 * @property autoplay
		 * @default true
		 * @type {boolean}
		 */
		this.autoplay = true;

		/**
		 * If true the video plays in loop.
		 *
		 * @property loop
		 * @default true
		 * @type {boolean}
		 */
		this.loop = true;

		/**
		 * Start time in seconds.
		 *
		 * @property playbackRate
		 * @default 1.0
		 * @type {number}
		 */
		this.playbackRate = 1.0;

		/**
		 * Video audio volume, its a values between 1.0 and 0.0.
		 *
		 * @property volume
		 * @default 1.0
		 * @type {number}
		 */
		this.volume = 1.0;

		/**
		 * Image is used to store a DOM video element.
		 *
		 * @property image
		 * @type {Element}
		 */
		this.image.crossOrigin = "anonymous";
		this.image.autoplay = this.autoplay;
		this.image.playbackRate = this.playbackRate;
		this.image.loop = this.loop;
		this.image.volume = this.volume;

		/**
		 * Video source resource.
		 *
		 * @property video
		 * @type {Video}
		 */
		this.video = null;
		this.setVideo(video);

		this.updateVideoFrame = () =>
		{
			if (this.disposed) return;
			this.needsUpdate = true;
			this.scheduleVideoFrame();
		};
		this.scheduleVideoFrame();
	}

	scheduleVideoFrame()
	{
		const {image} = this;
		if (typeof image.requestVideoFrameCallback === "function")
		{
			this.videoFrame = image.requestVideoFrameCallback(this.updateVideoFrame);
		}
	}

	update()
	{
		const {image} = this;
		if (!this.disposed && typeof image.requestVideoFrameCallback !== "function" && image.readyState >= image.HAVE_CURRENT_DATA)
		{
			this.needsUpdate = true;
		}
	}

	/**
	 * Set the video source to be used.
	 *
	 * Can be a Video, VideoStream or a URL String.
	 * 
	 * @param {Video | VideoStream | string} video
	 * @method setVideo
	 */
	setVideo(video)
	{
		if (this.playbackRestore) this.playbackRestore.abort();
		this.playbackRestore = null;
		this.image.autoplay = this.autoplay;
		if (video === null || video === undefined)
		{
			this.video = null;
			this.image.src = null;
			return;
		}

		this.video = typeof video === "string" ? new Video(video) : video;
		this.image.src = this.video.data;
	}

	/**
	 * Set video time in seconds.
	 * 
	 * @param {number} time
	 * @method setTime
	 */
	setTime(time)
	{
		this.image.currentTime = time;
	}

	/**
	 * Set loop mode.
	 * 
	 * @param {boolean} loop
	 * @method setLoop
	 */
	setLoop(loop)
	{
		this.loop = loop;
		this.image.loop = loop;
	}

	/**
	 * Set video volume.
	 * 
	 * @param {number} volume
	 * @method setVolume
	 */
	setVolume(volume)
	{
		this.volume = volume >= 0 && volume <= 1 ? volume : volume >= 0 ? 1.0 : 0.0;
		this.image.volume = this.volume;
	}

	/**
	 * Set autoplay value.
	 *
	 * If the image is already playing it will not stop playing.
	 *
	 * @method setAutoPlay
	 * @param {boolean} value If true the video will play automatically.
	 */
	setAutoPlay(value)
	{
		this.autoplay = value;
		this.image.autoplay = this.autoplay;
	}

	/**
	 * Set video playback speed.
	 * 
	 * @method setPlaybackRate
	 * @param {number} playbackRate
	 */
	setPlaybackRate(playbackRate)
	{
		this.playbackRate = playbackRate;
		this.image.playbackRate = playbackRate;
	}

	/**
	 * Pause video playback.
	 * 
	 * @method pause
	 */
	pause()
	{
		if (!this.image.paused)
		{
			this.image.pause();
		}
	}

	/**
	 * Start playing video.
	 * 
	 * @method play
	 */
	play()
	{
		if (this.image.paused)
		{
			this.image.play();
		}
	}

	/**
	 * Dispose video texture.
	 *
	 * Stops the video and cleans the DOM video element inside the VideoTexture.
	 * 
	 * @method dispose
	 */
	dispose()
	{
		if (!this.disposed && !this.playbackRestore)
		{
			this.suspendedPlayback = {time: this.image.currentTime, paused: this.image.paused};
		}
		this.disposed = true;
		if (this.videoFrame !== undefined)
		{
			this.image.cancelVideoFrameCallback(this.videoFrame);
			this.videoFrame = undefined;
		}
		if (this.playbackRestore) this.playbackRestore.abort();
		this.playbackRestore = null;
		super.dispose();
		this.image.pause();
		this.image.removeAttribute("src");
		this.image.load();
	}

	restore()
	{
		if (!this.disposed) return;
		this.disposed = false;
		if (this.video)
		{
			const {time, paused} = this.suspendedPlayback;
			this.setVideo(this.video);
			this.image.autoplay = false;
			this.playbackRestore = new AbortController();
			this.image.addEventListener("loadedmetadata", () =>
			{
				this.playbackRestore = null;
				const duration = this.image.duration;
				this.image.currentTime = Number.isFinite(duration) ? Math.min(time, duration) : time;
				this.image.autoplay = this.autoplay;
				this.image.playbackRate = this.playbackRate;
				if (paused) this.image.pause();
				else this.image.play().catch(() => {});
			}, {once: true, signal: this.playbackRestore.signal});
		}
		this.scheduleVideoFrame();
	}

	/**
	 * Create Video texture json description.
	 *
	 * @method toJSON
	 * @param {Object} meta
	 * @return {Object} json
	 */
	toJSON(meta)
	{
		var data = super.toJSON(meta);
		if (this.video) data.video = this.video.toJSON(meta).uuid;
		data.loop = this.loop;
		data.autoplay = this.autoplay;
		data.playbackRate = this.playbackRate;
		data.volume = this.volume;

		return data;
	}
}

VideoTexture.isVideoTexture = true;

export {VideoTexture};
