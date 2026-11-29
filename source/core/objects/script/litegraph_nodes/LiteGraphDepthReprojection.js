import {BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, Points, ShaderMaterial} from "three";
import {queueGraphSceneGeometry} from "../../../renderer/GraphSceneGeometry.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {texture2D, white} from "./TextureShaderTarget.js";

const vertexShader = `
uniform sampler2D u_color_texture, u_depth_texture;
uniform mat4 u_depth_ivp;
uniform vec2 u_inverse_size, u_near_far;
uniform float u_factor, u_depth_offset, u_point_size;
uniform bool u_linear_depth, u_depth_only, u_orthographic, u_skip_center;
uniform bool u_depth_reversed, u_camera_reversed, u_log_depth;
varying vec4 color;

vec4 sampleGrid(sampler2D source, vec2 uv) {
	ivec2 size = textureSize(source, 0);
	ivec2 limit = size - 1;
	vec2 pixel = uv * vec2(size);
	if (!u_skip_center) return texelFetch(source, clamp(ivec2(floor(pixel)), ivec2(0), limit), 0);
	pixel -= 0.5;
	ivec2 cell = ivec2(floor(pixel));
	vec2 f = fract(pixel);
	vec4 a = texelFetch(source, clamp(cell, ivec2(0), limit), 0);
	vec4 b = texelFetch(source, clamp(cell + ivec2(1, 0), ivec2(0), limit), 0);
	vec4 c = texelFetch(source, clamp(cell + ivec2(0, 1), ivec2(0), limit), 0);
	vec4 d = texelFetch(source, clamp(cell + ivec2(1), ivec2(0), limit), 0);
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
	vec2 uv = position.xy + (u_skip_center ? vec2(0.0) : 0.5 * u_inverse_size);
	float depth = sampleGrid(u_depth_texture, uv).r;
	if (u_depth_reversed) depth = 1.0 - depth;
	depth = clamp(depth * u_factor, 0.0, 1.0);
	float nearPlane = u_near_far.x;
	float farPlane = u_near_far.y;
	if (!u_orthographic && (u_linear_depth || u_log_depth)) {
		float distance = u_linear_depth ? mix(nearPlane, farPlane, depth) : exp2(depth * log2(farPlane + 1.0)) - 1.0;
		depth = farPlane * (max(nearPlane, distance) - nearPlane) / (max(nearPlane, distance) * (farPlane - nearPlane));
	}
	color = u_depth_only ? vec4(vec3(depth), 1.0) : sampleGrid(u_color_texture, uv);
	float clipDepth = (u_camera_reversed ? 1.0 - depth : depth * 2.0 - 1.0) + u_depth_offset;
	vec4 world = u_depth_ivp * vec4(uv * 2.0 - 1.0, clipDepth, 1.0);
	gl_Position = projectionMatrix * viewMatrix * world;
	gl_PointSize = u_point_size;
}
`;

class DepthReprojection
{
	static get title() {return "Depth Reprojection";}
	static get desc() {return "Reconstruct points or a mesh from a source camera’s color and depth textures.";}

	constructor()
	{
		this.addInput("color", "texture");
		this.addInput("depth", "texture");
		this.addInput("camera", "nunu_object,object,camera,component");
		this.properties = {enabled: true, pointSize: 1, offset: 0, factor: 1, triangles: false,
			depth_is_linear: false, skip_center: false, layers: 0xff};
		for (const [property, label] of [["enabled", "enabled"], ["triangles", "triangles"],
			["depth_is_linear", "linear depth"], ["skip_center", "skip texel centers"]])
		{
			this.addWidget("toggle", label, this.properties[property], null, {property});
		}
		for (const [property, label] of [["factor", "depth factor"], ["pointSize", "point size"],
			["offset", "depth offset"], ["layers", "layers"]])
		{
			this.addWidget("number", label, this.properties[property], null, {property, step: property === "layers" ? 1 : 0.05});
		}
		this.inverse = new Matrix4();
	}

	onGetInputs() {return [["enabled", "boolean"], ["factor", "number"]];}

	prepareGrid(width, height, triangles)
	{
		if (this.grid && width === this.width && height === this.height && triangles === this.triangles) return;
		this.onStop();
		const positions = new Float32Array(width * height * 3);
		for (let y = 0; y < height; y++)
		{
			for (let x = 0; x < width; x++)
			{
				const i = (y * width + x) * 3;
				positions[i] = x / width;
				positions[i + 1] = y / height;
			}
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new BufferAttribute(positions, 3));
		if (triangles)
		{
			const indices = new Uint32Array((width - 1) * (height - 1) * 6);
			let index = 0;
			for (let y = 0; y < height - 1; y++)
			{
				for (let x = 0; x < width - 1; x++)
				{
					const i = y * width + x;
					indices.set([i, i + 1, i + width, i + 1, i + width + 1, i + width], index);
					index += 6;
				}
			}
			geometry.setIndex(new BufferAttribute(indices, 1));
		}
		const material = new ShaderMaterial({
			vertexShader, fragmentShader: "varying vec4 color; void main() { gl_FragColor = color; }",
			side: DoubleSide, toneMapped: false, uniforms: {}
		});
		this.grid = triangles ? new Mesh(geometry, material) : new Points(geometry, material);
		this.grid.frustumCulled = false;
		this.width = width;
		this.height = height;
		this.triangles = triangles;
	}

	onExecute()
	{
		if (this.grid) this.grid.visible = false;
		const {scene, program} = scriptContext(this);
		const camera = this.getInputData(2) || (scene && (scene.cameras[0] || scene.defaultCamera));
		const enabled = this.getInputData(this.findInputSlot("enabled"));
		const depth = texture2D(this.getInputData(1));
		const color = texture2D(this.getInputData(0));
		if (!program || !scene || !camera || !depth || !(enabled == null ? this.properties.enabled : enabled)) return;
		const image = depth.image;
		if (!image || !image.width || !image.height || !(camera.isPerspectiveCamera || camera.isOrthographicCamera)) return;
		const {width, height} = image;
		const {triangles, pointSize, offset, depth_is_linear, skip_center, layers, factor} = this.properties;
		camera.updateWorldMatrix(true, false);
		this.inverse.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
		this.prepareGrid(width, height, Boolean(triangles));
		const linkedFactor = this.getInputData(this.findInputSlot("factor"));
		const values = {
			u_color_texture: color || white, u_depth_texture: depth, u_depth_ivp: this.inverse,
			u_inverse_size: [1 / width, 1 / height], u_near_far: [camera.near, camera.far],
			u_factor: Number.isFinite(linkedFactor) ? linkedFactor : factor,
			u_depth_offset: offset, u_point_size: Math.max(1, pointSize),
			u_linear_depth: Boolean(depth_is_linear), u_depth_only: !color,
			u_orthographic: Boolean(camera.isOrthographicCamera), u_skip_center: Boolean(skip_center),
			u_camera_reversed: Boolean(camera.reversedDepth), u_depth_reversed: Boolean(depth.depthReversed),
			u_log_depth: Boolean(depth.depthLogarithmic)
		};
		const {uniforms} = this.grid.material;
		for (const [name, value] of Object.entries(values))
		{
			if (uniforms[name]) uniforms[name].value = value;
			else uniforms[name] = {value};
		}
		this.grid.layers.mask = layers;
		this.grid.visible = true;
		queueGraphSceneGeometry(scene, this.grid);
	}

	onStop()
	{
		if (!this.grid) return;
		this.grid.visible = false;
		this.grid.geometry.dispose();
		this.grid.material.dispose();
		this.grid = null;
	}

	onRemoved() {this.onStop();}
}

registerNunuNode("texture/reproj.depth", DepthReprojection, {category: "Materials", accepts: "Camera", effect: "render"});
