import {DirectionalLight} from "three";

// LightShadow is not exported by three.js anymore, reach its prototype through a light shadow instance.
var LightShadowPrototype = Object.getPrototypeOf(Object.getPrototypeOf(new DirectionalLight().shadow));

LightShadowPrototype.toJSON = function()
{
	var data = {};

	data.bias = this.bias;
	data.radius = this.radius;

	data.mapSize =
	{
		x: this.mapSize.x,
		y: this.mapSize.y
	};
	
	data.camera =
	{
		top: this.camera.top,
		bottom: this.camera.bottom,
		far: this.camera.far,
		near: this.camera.near,
		left: this.camera.left,
		right: this.camera.right
	};

	return data;
};

LightShadowPrototype.fromJSON = function(data)
{
	if (data.bias !== undefined)
	{
		this.bias = data.bias;
	}
	if (data.radius !== undefined)
	{	
		this.radius = data.radius;
	}
	if (data.mapSize !== undefined)
	{
		const mapSize = data.mapSize;
		const [width, height] = Array.isArray(mapSize) ? mapSize : [mapSize.x, mapSize.y];
		if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)
		{
			this.mapSize.set(width, height);
		}
	}
	if (data.camera !== undefined)
	{
		var camera = data.camera;
		for (const property of ["top", "bottom", "left", "right", "near", "far", "fov", "aspect", "zoom"])
		{
			if (camera[property] !== undefined) this.camera[property] = camera[property];
		}
		this.camera.updateProjectionMatrix();
	}
};
