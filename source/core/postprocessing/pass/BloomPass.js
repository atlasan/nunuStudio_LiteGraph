import {WebGLRenderTarget, UniformsUtils, ShaderMaterial, AdditiveBlending, NoBlending, Vector2} from "three";
import {ConvolutionShader} from "three/examples/jsm/shaders/ConvolutionShader";
import {CopyShader} from "three/examples/jsm/shaders/CopyShader";
import {Pass} from "../Pass.js";

/**
 * Simple bloom effect pass.
 *
 * @class BloomPass
 * @module Postprocessing
 * @param {number} strength  Bloom effect strength.
 * @param {number} kernelSize Bloom kernel size.
 * @param {number} sigma Sigma.
 * @param {number} resolution Bloom buffer resolution.
 */
class BloomPass extends Pass
{
	constructor(strength, kernelSize, sigma, resolution)
	{
		super();

		this.type = "Bloom";
		this.copyToScreen = true;

		this.createQuadScene();

		this.strength = strength !== undefined ? strength : 1;
		this.kernelSize = kernelSize !== undefined ? kernelSize : 25;
		this.sigma = sigma !== undefined ? sigma : 4.0;
		this.resolution = resolution !== undefined ? resolution : 256;

		// Render targets
		this.renderTargetX = new WebGLRenderTarget(this.resolution, this.resolution, Pass.RGBALinear);

		// Render targets
		this.renderTargetY = new WebGLRenderTarget(this.resolution, this.resolution, Pass.RGBALinear);

		// Copy material
		this.copyUniforms = UniformsUtils.clone(CopyShader.uniforms);

		// Copy material
		this.materialCopy = new ShaderMaterial(
			{
				uniforms: this.copyUniforms,
				vertexShader: CopyShader.vertexShader,
				fragmentShader: CopyShader.fragmentShader,
				blending: AdditiveBlending,
				transparent: true,
				depthTest: false,
				depthWrite: false
			});

		// Convolution material
		this.convolutionUniforms = UniformsUtils.clone(ConvolutionShader.uniforms);
		this.convolutionUniforms["uImageIncrement"].value = BloomPass.blurX;
		this.convolutionUniforms["cKernel"].value = BloomPass.buildKernel(this.sigma);
		this.materialConvolution = new ShaderMaterial(
			{
				uniforms: this.convolutionUniforms,
				vertexShader: ConvolutionShader.vertexShader,
				fragmentShader: ConvolutionShader.fragmentShader,
				defines:
{
	"KERNEL_SIZE_FLOAT": this.kernelSize.toFixed(1),
	"KERNEL_SIZE_INT": this.kernelSize.toFixed(0)
}
			});
	}

	render(renderer, writeBuffer, readBuffer, delta, maskActive, scene, camera)
	{
		if (maskActive)
		{
			renderer.context.disable(renderer.context.STENCIL_TEST);
		}

		// Render quad with blured scene into texture (convolution pass 1)
		this.quad.material = this.materialConvolution;
		this.convolutionUniforms["tDiffuse"].value = readBuffer.texture;
		this.convolutionUniforms["uImageIncrement"].value = BloomPass.blurX;
		renderer.setRenderTarget(this.renderTargetX);
		renderer.clear(true, true, true);
		renderer.render(this.scene, this.camera);

		// Render quad with blured scene into texture (convolution pass 2)
		this.convolutionUniforms["tDiffuse"].value = this.renderTargetX.texture;
		this.convolutionUniforms["uImageIncrement"].value = BloomPass.blurY;
		renderer.setRenderTarget(this.renderTargetY);
		renderer.clear(true, true, true);
		renderer.render(this.scene, this.camera);

		if (maskActive)
		{
			renderer.context.enable(renderer.context.STENCIL_TEST);
		}

		// Copy original scene to the output
		renderer.autoClear = false;
		renderer.setRenderTarget(writeBuffer);
		this.quad.material = this.materialCopy;
		this.materialCopy.blending = NoBlending;
		this.copyUniforms["tDiffuse"].value = readBuffer.texture;
		this.copyUniforms["opacity"].value = 1.0;
		renderer.render(this.scene, this.camera);

		// Superimpose blur
		this.materialCopy.blending = AdditiveBlending;
		this.copyUniforms["tDiffuse"].value = this.renderTargetY.texture;
		this.copyUniforms["opacity"].value = this.strength;
		renderer.render(this.scene, this.camera);
	}

	toJSON(meta)
	{
		var data = super.toJSON(meta);

		data.strength = this.strength;
		data.kernelSize = this.kernelSize;
		data.sigma = this.sigma;
		data.resolution = this.resolution;

		return data;
	}
}

/**
 * Build a normalized gaussian kernel to be used with the convolution shader.
 *
 * Was part of the ConvolutionShader, removed from later three.js releases.
 *
 * @static
 * @method buildKernel
 * @param {number} sigma Standard deviation of the gaussian.
 * @return {number[]} Kernel values, limited to 25 elements.
 */
BloomPass.buildKernel = function(sigma)
{
	var kernelSize = Math.min(2 * Math.ceil(sigma * 3.0) + 1, 25);
	var halfWidth = (kernelSize - 1) * 0.5;
	var values = [];
	var sum = 0.0;

	// The sqrt(2 * pi) * sigma term is not required, the values are normalized
	for (var i = 0; i < kernelSize; i++)
	{
		var x = i - halfWidth;
		values.push(Math.exp(-(x * x) / (2.0 * sigma * sigma)));
		sum += values[i];
	}

	for (var j = 0; j < kernelSize; j++)
	{
		values[j] /= sum;
	}

	return values;
};

BloomPass.blurX = new Vector2(0.001953125, 0.0);
BloomPass.blurY = new Vector2(0.0, 0.001953125);

export {BloomPass};
