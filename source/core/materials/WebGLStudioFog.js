import {FogExp2} from "three";

/** Scene settings for the original WebGLStudio exponential ShaderCode fog formula. */
export class WebGLStudioFog extends FogExp2
{
	static get mode() {return 3;}

	constructor(color, density = 0.001, start = 0)
	{
		super(color, density);
		this.start = start;
	}

	clone()
	{
		return new WebGLStudioFog(this.color, this.density, this.start);
	}

	toJSON()
	{
		return {...super.toJSON(), type: "WebGLStudioFog", start: this.start};
	}
}
