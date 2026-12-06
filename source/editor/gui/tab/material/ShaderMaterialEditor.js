import {PerspectiveCamera, Scene, Object3D, PointLight, AmbientLight, Mesh, FrontSide, BackSide, DoubleSide, NoBlending, NormalBlending, AdditiveBlending, SubtractiveBlending, MultiplyBlending, Spherical} from "three";
import {Locale} from "../../../locale/LocaleManager.js";
import {Sky} from "../../../../core/objects/misc/Sky.js";
import {Mouse} from "../../../../core/input/Mouse.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";
import {CodeEditor} from "../code/CodeEditor.js";
import {Global} from "../../../Global.js";
import {Editor} from "../../../Editor.js";
import {TabGroup} from "../../../components/tabs/TabGroup.js";
import {TabComponent} from "../../../components/tabs/TabComponent.js";
import {TableForm} from "../../../components/TableForm.js";
import {RendererCanvas} from "../../../components/RendererCanvas.js";
import {TextBox} from "../../../components/input/TextBox.js";
import {NumberBox} from "../../../components/input/NumberBox.js";
import {DropdownList} from "../../../components/input/DropdownList.js";
import {Component} from "../../../components/Component.js";
import {CheckBox} from "../../../components/input/CheckBox.js";
import {DualDivision} from "../../../components/containers/DualDivision.js";
import {DualContainer} from "../../../components/containers/DualContainer.js";
import {ShaderGraphEditor} from "./ShaderGraphEditor.js";
import {ShaderGraphMaterial, findShaderTexture, shaderGraphMarker, textureUniforms, uniformTypes} from "../../../../core/materials/ShaderGraphMaterial.js";
import {WebGLStudioShaderMaterial} from "../../../../core/materials/WebGLStudioShaderMaterial.js";
import {planarReflectionResolutions} from "../../../../core/materials/PlanarReflection.js";
import {LightConverter} from "../../../../core/utils/LightConverter.js";
import {MaterialEditor} from "./MaterialEditor.js";

const previewDistance = 2.5;

class ShaderMaterialEditor extends MaterialEditor 
{
	constructor(parent, closeable, container, index) 
	{
	// static-check: allow-no-super (built without calling super(), keeping the original ES5 semantics)
		var self = Reflect.construct(TabComponent, [parent, closeable, container, index, Locale.material, Global.FILE_PATH + "icons/misc/material.png"], new.target);


		// Preview configuration
		self.previewForm = new TableForm();
		self.previewForm.setAutoSize(false);
		self.previewForm.addText(Locale.configuration);
		self.previewForm.nextRow();
	
		// Canvas
		self.canvas = new RendererCanvas();
		self.canvas.element.classList.add("shader-material-preview");
		self.canvas.setOnResize(function(x, y)
		{
			self.camera.aspect = x / y;
			self.camera.updateProjectionMatrix();
		});

		// Mouse
		self.mouse = new Mouse(window, true);
		self.mouse.setCanvas(self.canvas.element);

		// Preview division
		self.preview = new DualContainer();
		self.preview.orientation = DualDivision.VERTICAL;
		self.preview.tabPosition = 0.8;
		self.preview.tabPositionMin = 0.05;
		self.preview.tabPositionMax = 0.95;
		self.preview.attachA(self.canvas);
		self.preview.attachB(self.previewForm);

		// Tab container
		self.tab = new TabGroup();
		self.tab.element.style.backgroundColor = "var(--bar-color)";
		self.tab.buttonSize.set(150, 25);

		// Main container
		self.main = new DualContainer(self);
		self.main.tabPosition = 0.5;
		self.main.tabPositionMin = 0.05;
		self.main.tabPositionMax = 0.95;
		self.main.attachA(self.preview);
		self.main.attachB(self.tab);

		// Material UI File element
		self.asset = null;

		// Attached material
		self.material = null;

		// Material camera
		self.camera = new PerspectiveCamera(80, self.canvas.size.x/self.canvas.size.y);
		self.camera.position.set(0, 0, previewDistance);
		self.previewOrbit = new Spherical();
	
		// Scene
		self.scene = new Scene();
	
		// Interactive object
		self.interactive = new Object3D();
		self.scene.add(self.interactive);
	
		// Scene
		self.sky = new Sky();
		self.sky.visible = false;
		self.scene.add(self.sky);

		self.pointLight = LightConverter.fromLegacy(new PointLight(0x777777));
		self.pointLight.position.set(-3, 0, 3);
		self.pointLight.visible = false;
		self.scene.add(self.pointLight);
	
		self.ambientLight = LightConverter.fromLegacy(new AmbientLight(0x555555));
		self.ambientLight.visible = false;
		self.scene.add(self.ambientLight);

		// Mesh
		self.mesh = new Mesh(MaterialEditor.geometries[0][1], null);
		self.interactive.add(self.mesh);
	
		// Test model
		self.previewForm.addText(Locale.geometry);
		self.testModel = new DropdownList(self.previewForm);
		self.testModel.size.set(100, 18);
		for (var i = 0; i < MaterialEditor.geometries.length; i++)
		{
			self.testModel.addValue(MaterialEditor.geometries[i][0], i);
		}
		self.testModel.setOnChange(function()
		{
			var value = self.testModel.getSelectedIndex();
			self.mesh.geometry = MaterialEditor.geometries[value][1];
		});
		self.previewForm.add(self.testModel);
		self.previewForm.nextRow();

		self.previewForm.addText(Locale.previewDrag);
		self.previewDrag = new DropdownList(self.previewForm);
		self.previewDrag.select.setAttribute("aria-label", Locale.previewDrag);
		self.previewDrag.size.set(125, 18);
		self.previewDrag.addValue(Locale.rotateModel, "model");
		self.previewDrag.addValue(Locale.orbitCamera, "camera");
		self.previewForm.add(self.previewDrag);
		const resetPreview = new Component(self.previewForm, "button");
		resetPreview.size.set(95, 18);
		resetPreview.element.type = "button";
		resetPreview.element.textContent = Locale.resetPreview;
		resetPreview.element.addEventListener("click", () =>
		{
			self.interactive.quaternion.identity();
			self.camera.position.set(0, 0, previewDistance);
			self.camera.lookAt(0, 0, 0);
		});
		self.previewForm.add(resetPreview);
		self.previewForm.nextRow();

		// Sky
		self.previewForm.addText(Locale.sky);
		self.skyEnabled = new CheckBox(self.previewForm);
		self.skyEnabled.size.set(18, 18);
		self.skyEnabled.setValue(self.sky.visible);
		self.skyEnabled.setOnChange(function()
		{
			self.sky.visible = self.skyEnabled.getValue();
		});
		self.previewForm.add(self.skyEnabled);
		self.previewForm.nextRow();

		// Point Light
		self.previewForm.addText(Locale.pointLight);
		self.lightEnabled = new CheckBox(self.previewForm);
		self.lightEnabled.size.set(18, 18);
		self.lightEnabled.setValue(self.pointLight.visible);
		self.lightEnabled.setOnChange(function()
		{
			self.pointLight.visible = self.lightEnabled.getValue();
		});
		self.previewForm.add(self.lightEnabled);
		self.previewForm.nextRow();

		// Ambient Light
		self.previewForm.addText(Locale.ambientLight);
		self.ambientLightEnabled = new CheckBox(self.previewForm);
		self.ambientLightEnabled.size.set(18, 18);
		self.ambientLightEnabled.setValue(self.ambientLight.visible);
		self.ambientLightEnabled.setOnChange(function()
		{
			self.ambientLight.visible = self.ambientLightEnabled.getValue();
		});
		self.previewForm.add(self.ambientLightEnabled);
		self.previewForm.nextRow();

		// General
		self.general = self.tab.addTab(TabComponent, false);
		self.general.setIcon(Global.FILE_PATH + "icons/misc/material.png");
		self.general.setName(Locale.material);

		self.form = new TableForm(self.general);
		self.form.setAutoSize(false);

		// Name
		self.form.addText(Locale.name);
		self.name = new TextBox(self.form);
		self.name.size.set(200, 18);
		self.name.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "name", self.name.getText()));
			Editor.updateObjectsViewsGUI();
		});
		self.form.add(self.name);
		self.form.nextRow();

		// Side
		self.form.addText(Locale.side);
		self.side = new DropdownList(self.form);
		self.side.position.set(100, 85);
		self.side.size.set(150, 18);
		self.side.addValue(Locale.front, FrontSide);
		self.side.addValue(Locale.back, BackSide);
		self.side.addValue(Locale.double, DoubleSide);
		self.side.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "side", self.side.getValue()));
			self.material.needsUpdate = true;
		});
		self.form.add(self.side);
		self.form.nextRow();

		// Test depth
		self.form.addText(Locale.depthTest);
		self.depthTest = new CheckBox(self.form);
		self.depthTest.size.set(18, 18);
		self.depthTest.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "depthTest", self.depthTest.getValue()));
			self.material.needsUpdate = true;
		});
		self.form.add(self.depthTest);
		self.form.nextRow();
	
		// Write depth
		self.form.addText(Locale.depthWrite);
		self.depthWrite = new CheckBox(self.form);
		self.depthWrite.size.set(18, 18);
		self.depthWrite.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "depthWrite", self.depthWrite.getValue()));
			self.material.needsUpdate = true;
		});
		self.form.add(self.depthWrite);
		self.form.nextRow();

		// Transparent
		self.form.addText(Locale.transparent);
		self.transparent = new CheckBox(self.form);
		self.transparent.size.set(18, 18);
		self.transparent.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "transparent", self.transparent.getValue()));
			self.material.needsUpdate = true;
		});
		self.form.add(self.transparent);
		self.form.nextRow();
	
		// Blending mode
		self.form.addText(Locale.blendingMode);
		self.blending = new DropdownList(self.form);
		self.blending.position.set(100, 85);
		self.blending.size.set(100, 18);
		self.blending.addValue(Locale.none, NoBlending);
		self.blending.addValue(Locale.normal, NormalBlending);
		self.blending.addValue(Locale.additive, AdditiveBlending);
		self.blending.addValue(Locale.subtractive, SubtractiveBlending);
		self.blending.addValue(Locale.multiply, MultiplyBlending);
		self.blending.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "blending", self.blending.getValue()));
			self.material.needsUpdate = true;
		});
		self.form.add(self.blending);
		self.form.nextRow();

		// Wireframe
		self.form.addText(Locale.wireframe);
		self.wireframe = new CheckBox(self.form);
		self.wireframe.size.set(18, 18);
		self.wireframe.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.material, "wireframe", self.wireframe.getValue()));
		});
		self.form.add(self.wireframe);
		self.form.nextRow();

		// Fragment tab
		self.fragmentShader = self.tab.addTab(CodeEditor, false);
		self.fragmentShader.setName(Locale.fragment);
		self.fragmentShader.setLanguage("glsl");
		self.fragmentShader.setOnChange(function()
		{
			const source = self.fragmentShader.getText();
			if (self.material && source !== self.material.fragmentShader)
			{
				Editor.addAction(new ChangeAction(self.material, "fragmentShader", source));
			}
		});

		// Vertex tab
		self.vertexShader = self.tab.addTab(CodeEditor, false);
		self.vertexShader.setName(Locale.vertex);
		self.vertexShader.setLanguage("glsl");
		self.vertexShader.setOnChange(function()
		{
			const source = self.vertexShader.getText();
			if (self.material && source !== self.material.vertexShader)
			{
				Editor.addAction(new ChangeAction(self.material, "vertexShader", source));
			}
		});
	
		return self;
	}

	attach(material, asset) 
	{
		if (this.stopTrackingUniformReferences) this.stopTrackingUniformReferences();
		this.mesh.material = material;

		if (asset !== undefined)
		{
			this.asset = asset;
		}

		this.material = material;
		this.updateMetadata();

		// Base
		this.name.setText(material.name);
		this.side.setValue(material.side);
		this.depthTest.setValue(material.depthTest);
		this.depthWrite.setValue(material.depthWrite);
		this.transparent.setValue(material.transparent);
		this.blending.setValue(material.blending);	
		this.wireframe.setValue(material.wireframe);

		if (material instanceof ShaderGraphMaterial)
		{
			if (!this.graphEditor)
			{
				this.tab.removeTab(this.fragmentShader);
				this.tab.removeTab(this.vertexShader);
				this.graphEditor = this.tab.addTab(ShaderGraphEditor, false);
				this.graphEditor.openUniforms = (connection) =>
				{
					this.tab.selectTab(this.general);
					this.editUniformName(null, connection);
				};
				this.canvas.renderer.debug.onShaderError = (gl, program, vertex, fragment) =>
				{
					const message = [gl.getShaderInfoLog(fragment), gl.getShaderInfoLog(vertex)]
						.filter((log) => log && log.trim()).join("\n").trim() ||
						(gl.getProgramInfoLog(program) || "").trim() || "The GPU could not link the shader.";
					if ((gl.getShaderSource(fragment) || "").includes(shaderGraphMarker))
					{
						this.material.shaderCompileErrors.set(this.material.shaderSourceKey, message);
					}
					else
					{
						console.error(message);
					}
				};
				this.firstUniformRow = this.form.rows.length;
			}
			this.refreshUniformControls();
			this.stopTrackingUniformReferences = material.graph.events.on("graph-changed", () =>
			{
				this.uniformReferencesChanged = true;
			});
			this.previewLit = false;
			this.graphEditor.attach(material);
			this.tab.selectTab(this.graphEditor);
		}
		else
		{
			this.fragmentShader.setText(material.fragmentShader);
			this.vertexShader.setText(material.vertexShader);
			if (material instanceof WebGLStudioShaderMaterial)
			{
				if (material.lights) this.showPreviewLights();
				this.showStandaloneUniforms();
			}
		}
	}

	/**
	 * Turn on the preview's point and ambient lights for a material that uses scene lights.
	 */
	showPreviewLights()
	{
		this.pointLight.visible = this.ambientLight.visible = true;
		this.lightEnabled.setValue(true);
		this.ambientLightEnabled.setValue(true);
	}

	showStandaloneUniforms()
	{
		const {material, form} = this;
		this.firstUniformRow ??= form.rows.length;
		while (form.rows.length > this.firstUniformRow) form.removeLastRow();
		this.uniformControlUpdates = [];
		this.texturePickerUpdates = [];
		const label = "Ignore frustum culling";
		form.addText(label);
		const culling = new Component(form, "input");
		culling.size.set(18, 18);
		culling.element.type = "checkbox";
		culling.element.setAttribute("aria-label", label);
		this.trackUniformControl(() => material.ignoreFrustumCulling, (value) => {culling.element.checked = value;});
		culling.element.addEventListener("change", () =>
			Editor.addAction(new ChangeAction(material, "ignoreFrustumCulling", culling.element.checked)));
		form.add(culling);
		form.nextRow();
		if (material.supportsPlanarReflection)
		{
			form.addText("Reflection");
			const mode = new DropdownList(form);
			mode.size.set(170, 18);
			mode.select.setAttribute("aria-label", "Reflection");
			mode.addValue("Scene environment", "scene");
			mode.addValue("Planar reflection (local Z)", "planar-z");
			mode.addValue("Planar reflection (local Y)", "planar-y");
			mode.setOnChange(() => Editor.addAction(new ChangeAction(material, "reflectionMode", mode.getValue())));
			form.add(mode);
			form.nextRow();

			form.addText("Reflection resolution");
			const resolution = new DropdownList(form);
			resolution.size.set(170, 18);
			resolution.select.setAttribute("aria-label", "Reflection resolution");
			for (const size of planarReflectionResolutions) resolution.addValue(`${size} × ${size}`, size);
			resolution.setOnChange(() => Editor.addAction(new ChangeAction(material, "planarReflectionResolution", resolution.getValue())));
			form.add(resolution);
			form.nextRow();
			this.trackUniformControl(() => material.reflectionMode, (value) =>
			{
				mode.setValue(value);
				resolution.select.disabled = value === "scene";
			});
			this.trackUniformControl(() => material.planarReflectionResolution, (value) => resolution.setValue(value));
		}
		if (!material.uniformControls.length) return;
		form.addText("Uniforms");
		form.nextRow();
		for (const {symbol, type, label, texturePath} of material.uniformControls)
		{
			const uniform = material.uniforms[symbol];
			if (!uniform) continue;
			const change = (value) => Editor.addAction(new ChangeAction(uniform, "value", value));
			if (type === "sampler2D" || type === "samplerCube")
			{
				form.addText(label);
				const picker = new DropdownList(form);
				picker.size.set(170, 18);
				picker.select.setAttribute("aria-label", label);
				const refresh = () =>
				{
					picker.clearValues();
					picker.addValue(texturePath ? `None (${texturePath})` : "None", null);
					for (const texture of Object.values(Editor.program.textures))
					{
						if (!!texture.isCubeTexture === (type === "samplerCube")) picker.addValue(texture.name, texture);
					}
					picker.setValue(uniform.value);
				};
				refresh();
				this.texturePickerUpdates.push(refresh);
				this.trackUniformControl(() => uniform.value, (value) => picker.setValue(value));
				picker.setOnChange(() => change(picker.getValue()));
				form.add(picker);
				form.nextRow();
				continue;
			}
			if (type === "bool")
			{
				form.addText(label);
				const field = new Component(form, "input");
				field.size.set(18, 18);
				field.element.type = "checkbox";
				field.element.setAttribute("aria-label", label);
				this.trackUniformControl(() => uniform.value, (value) => {field.element.checked = value;});
				field.element.addEventListener("change", () => change(field.element.checked));
				form.add(field);
				form.nextRow();
				continue;
			}
			const components = Array.isArray(uniform.value) ? uniform.value.length : 1;
			for (let i = 0; i < components; i++)
			{
				const componentLabel = components === 1 ? label : type.startsWith("mat") ? `${label}[${i}]` : `${label}.${"xyzw"[i]}`;
				form.addText(componentLabel);
				const field = new NumberBox(form);
				field.element.setAttribute("aria-label", componentLabel);
				field.size.set(85, 18);
				field.setStep(type === "int" ? 1 : 0.01);
				this.trackUniformControl(() => components === 1 ? uniform.value : uniform.value[i], (value) => field.setValue(value));
				field.setOnChange(() =>
				{
					const entered = field.getValue();
					if (!Number.isFinite(entered)) return;
					const value = type === "int" ? Math.trunc(entered) : entered;
					field.setValue(value);
					change(components === 1 ? value : uniform.value.map((item, index) => index === i ? value : item));
				});
				form.add(field);
				form.nextRow();
			}
		}
		form.updateInterface();
	}

	refreshUniformControls()
	{
		const {material, form} = this;
		this.shownUniformDefinitions = material.uniformDefinitions;
		this.uniformControlUpdates = [];
		this.uniformReferenceUpdates = [];
		this.uniformReferencesChanged = false;
		this.texturePickerUpdates = [];
		while (form.rows.length >= this.firstUniformRow) form.removeLastRow();
		form.nextRow();
		form.addText("Uniforms");
		form.nextRow();

		form.addText("Name");
		this.uniformName = new TextBox(form);
		this.uniformName.element.setAttribute("aria-label", "Uniform name");
		this.uniformName.element.placeholder = "e.g. glaze_color";
		this.uniformName.size.set(170, 20);
		form.add(this.uniformName);
		form.nextRow();

		form.addText("Type");
		const types = new DropdownList(form);
		types.select.setAttribute("aria-label", "Uniform type");
		types.size.set(120, 20);
		const setTypes = (choices, selected) =>
		{
			types.clearValues();
			const labels = {texture: "Texture 2D", cubemap: "Cubemap"};
			for (const type of choices) types.addValue(labels[type] || type, type);
			types.setValue(selected);
		};
		setTypes(uniformTypes, "float");
		form.add(types);
		form.nextRow();

		const submit = new Component(form, "button");
		submit.element.type = "button";
		submit.element.textContent = "Add Uniform";
		submit.size.set(120, 22);
		const cancel = new Component(form, "button");
		cancel.element.type = "button";
		cancel.element.textContent = "Cancel Rename";
		cancel.size.set(120, 22);
		cancel.setVisibility(false);
		let editing = null;
		let pendingConnection = null;
		this.editUniformName = (definition, connection = null) =>
		{
			editing = definition;
			pendingConnection = connection;
			const choices = connection ? connection.types : uniformTypes;
			submit.element.textContent = editing ? "Rename Uniform" : connection ? "Add and Connect" : "Add Uniform";
			cancel.element.textContent = editing ? "Cancel Rename" : "Cancel";
			cancel.setVisibility(!!(editing || connection));
			setTypes(choices, editing ? editing.type : choices[0]);
			types.setDisabled(!!editing || choices.length === 1);
			const {element} = this.uniformName;
			this.uniformName.setText(editing ? editing.name : "");
			element.setCustomValidity("");
			form.updateInterface();
			element.focus();
			element.select();
		};
		const returnToGraph = () =>
		{
			this.tab.selectTab(this.graphEditor);
			this.graphEditor.graphCanvas.canvas.focus();
		};
		const cancelEdit = () =>
		{
			const wasConnecting = !!pendingConnection;
			this.editUniformName(null);
			if (wasConnecting) returnToGraph();
		};
		const saveUniform = () =>
		{
			const name = this.uniformName.getText().trim();
			try
			{
				if (editing)
				{
					if (name === editing.name)
					{
						this.editUniformName(null);
						return;
					}
					const {before, after} = material.renameUniformLayouts(editing.name, name);
					Editor.addAction(new ChangeAction(material, "uniformLayout", after, before));
				}
				else
				{
					const layout = material.layoutWithUniform(name, types.getValue());
					if (pendingConnection) this.graphEditor.addConnectedUniform(layout, pendingConnection);
					else Editor.addAction(new ChangeAction(material, "uniformLayout", layout));
				}
				this.refreshUniformControls();
				if (editing) form.element.querySelector(`[aria-label="Rename uniform ${name}"]`).focus();
				if (pendingConnection) returnToGraph();
			}
			catch (error)
			{
				this.uniformName.element.setCustomValidity(error.message);
				this.uniformName.element.reportValidity();
			}
		};
		submit.element.addEventListener("click", saveUniform);
		cancel.element.addEventListener("click", cancelEdit);
		this.uniformName.element.addEventListener("input", () => this.uniformName.element.setCustomValidity(""));
		this.uniformName.element.addEventListener("keydown", (event) =>
		{
			if (event.key === "Enter") saveUniform();
			if (event.key === "Escape" && (editing || pendingConnection)) cancelEdit();
		});
		form.add(submit);
		form.add(cancel);
		this.form.nextRow();
		for (const definition of material.uniformDefinitions)
		{
			const {name, type} = definition;
			const uniform = material.uniforms["u_" + name];
			if (Object.hasOwn(textureUniforms, type))
			{
				this.form.addText(name);
				const picker = new DropdownList(this.form);
				picker.select.setAttribute("aria-label", name);
				picker.size.set(170, 18);
				const updateOptions = () =>
				{
					picker.clearValues();
					picker.addValue("None", null);
					for (const texture of Object.values(Editor.program.textures))
					{
						if (material.isUniformValue(definition, texture)) picker.addValue(texture.name, texture);
					}
					picker.setValue(uniform.value);
				};
				updateOptions();
				this.texturePickerUpdates.push(updateOptions);
				this.trackUniformControl(() => uniform.value, (value) => picker.setValue(value));
				picker.setOnChange(() => Editor.addAction(new ChangeAction(uniform, "value", picker.getValue())));
				this.form.add(picker);
				this.addUniformActions(definition, uniform);
				this.form.nextRow();
				this.form.addText("Default " + name);
				const path = new TextBox(this.form);
				path.element.setAttribute("aria-label", "Default " + name);
				path.element.placeholder = "Texture resource path";
				path.size.set(170, 18);
				this.trackUniformControl(() => definition.value || "", (value) => path.setText(value));
				path.setOnChange(() => Editor.addAction(new ChangeAction(definition, "value", path.getText().trim() || null)));
				this.form.add(path);
				this.form.nextRow();
				continue;
			}
			const size = type === "float" ? 1 : Number(type.slice(-1));
			for (let i = 0; i < size; i++)
			{
				const label = size === 1 ? name : name + "." + "xyzw"[i];
				this.form.addText(label);
				const field = new NumberBox(this.form);
				field.element.setAttribute("aria-label", label);
				field.size.set(85, 18);
				field.setStep(0.01);
				this.trackUniformControl(() => size === 1 ? uniform.value : uniform.value[i], (value) => field.setValue(value));
				field.setOnChange(() =>
				{
					const value = field.getValue();
					if (!Number.isFinite(value)) return;
					const next = size === 1 ? value : uniform.value.map((component, index) => index === i ? value : component);
					Editor.addAction(new ChangeAction(uniform, "value", next));
				});
				this.form.add(field);
				if (i === 0) this.addUniformActions(definition, uniform);
				this.form.nextRow();
				this.form.addText("Default " + label);
				const defaultField = new NumberBox(this.form);
				defaultField.element.setAttribute("aria-label", "Default " + label);
				defaultField.size.set(85, 18);
				defaultField.setStep(0.01);
				this.trackUniformControl(() => size === 1 ? definition.value : definition.value[i], (value) => defaultField.setValue(value));
				defaultField.setOnChange(() =>
				{
					const value = defaultField.getValue();
					if (!Number.isFinite(value)) return;
					const next = size === 1 ? value : definition.value.map((component, index) => index === i ? value : component);
					Editor.addAction(new ChangeAction(definition, "value", next));
				});
				this.form.add(defaultField);
				this.form.nextRow();
			}
		}
		form.updateInterface();
	}

	addUniformActions(definition, uniform)
	{
		const reset = new Component(this.form, "button");
		const button = reset.element;
		button.type = "button";
		button.textContent = "Reset";
		button.setAttribute("aria-label", "Reset " + definition.name + " to graph default");
		reset.size.set(64, 20);
		const getDefault = () =>
		{
			if (!Object.hasOwn(textureUniforms, definition.type) || !definition.value) return definition.value;
			const texture = findShaderTexture(Editor.program.textures, definition.value);
			return texture && this.material.isUniformValue(definition, texture) ? texture : undefined;
		};
		const cannotReset = (value) => value === undefined || (Array.isArray(value)
			? value.every((component, index) => component === uniform.value[index])
			: value === uniform.value);
		this.trackUniformControl(() => {
			const value = getDefault();
			return value === undefined ? "unavailable" : cannotReset(value) ? "default" : "override";
		}, (state) => {
			button.disabled = state !== "override";
			button.title = state === "unavailable" ? "Import the graph’s default texture to reset this uniform" : "Reset to graph default";
		});
		button.addEventListener("click", () =>
		{
			const value = getDefault();
			if (!cannotReset(value))
			{
				Editor.addAction(new ChangeAction(uniform, "value", Array.isArray(value) ? value.slice() : value));
			}
		});
		this.form.add(reset);

		this.form.nextRow();
		const rename = new Component(this.form, "button");
		rename.element.type = "button";
		rename.element.textContent = "Rename";
		rename.element.setAttribute("aria-label", "Rename uniform " + definition.name);
		rename.size.set(70, 20);
		rename.element.addEventListener("click", () => this.editUniformName(definition));
		this.form.add(rename);

		const referenceAction = new Component(this.form, "button");
		const action = referenceAction.element;
		action.type = "button";
		referenceAction.size.set(145, 20);
		const {name} = definition;
		const {material} = this;
		const updateReferenceAction = () =>
		{
			const referenced = material.getUniformReferences(name).length !== 0;
			action.textContent = referenced ? "Find References" : "Remove";
			action.setAttribute("aria-label", referenced ? `Find references to ${name}` : `Remove uniform ${name}`);
			action.title = referenced ? "Show the nodes that use this uniform" : "Remove this uniform from the material";
		};
		updateReferenceAction();
		this.uniformReferenceUpdates.push(updateReferenceAction);
		action.addEventListener("click", () =>
		{
			const references = material.getUniformReferences(name);
			if (references.length)
			{
				this.tab.selectTab(this.graphEditor);
				const {graphCanvas} = this.graphEditor;
				graphCanvas.selectNodes(references);
				graphCanvas.centerOnNode(references[0]);
				graphCanvas.canvas.focus();
				return;
			}
			Editor.addAction(new ChangeAction(material, "uniformLayout", material.layoutWithoutUniform(name)));
			this.refreshUniformControls();
			this.uniformName.element.focus();
		});
		this.form.add(referenceAction);
	}

	trackUniformControl(read, write)
	{
		let shown = read();
		write(shown);
		this.uniformControlUpdates.push(() =>
		{
			const current = read();
			if (current !== shown)
			{
				shown = current;
				write(current);
			}
		});
	}

	rotatePreview(x, y)
	{
		if (this.previewDrag.getValue() !== "camera") return super.rotatePreview(x, y);
		const orbit = this.previewOrbit.setFromVector3(this.camera.position);
		orbit.theta -= x * 0.005;
		orbit.phi -= y * 0.005;
		this.camera.position.setFromSpherical(orbit.makeSafe());
		this.camera.lookAt(0, 0, 0);
	}

	update()
	{
		super.update();
		if (this.graphEditor)
		{
			this.graphEditor.rememberWorkingGraph();
			if (this.shownUniformDefinitions !== this.material.uniformDefinitions) this.refreshUniformControls();
			if (this.general.active)
			{
				if (this.uniformReferencesChanged)
				{
					this.uniformReferencesChanged = false;
					this.uniformReferenceUpdates.forEach((update) => update());
				}
			}
			this.graphEditor.update();
			// A Scene Lighting node turns on material lights. Light the preview once when that happens; the toggles stay the user's.
			if (this.material.lights && !this.previewLit) this.showPreviewLights();
			this.previewLit = this.material.lights;
		}
		if (this.general.active && this.uniformControlUpdates) this.uniformControlUpdates.forEach((update) => update());
	}

	updateObjectsView()
	{
		super.updateObjectsView();
		if (this.texturePickerUpdates) this.texturePickerUpdates.forEach((update) => update());
		if (this.material instanceof WebGLStudioShaderMaterial)
		{
			if (this.vertexShader.getText() !== this.material.vertexShader) this.vertexShader.setText(this.material.vertexShader);
			if (this.fragmentShader.getText() !== this.material.fragmentShader) this.fragmentShader.setText(this.material.fragmentShader);
		}
	}

	destroy()
	{
		if (this.stopTrackingUniformReferences) this.stopTrackingUniformReferences();
		if (this.graphEditor)
		{
			this.tab.removeTab(this.graphEditor);
		}
		super.destroy();
	}

	updateSize() 
	{
		TabComponent.prototype.updateSize.call(this);

		this.main.size.copy(this.size);
		this.main.updateInterface();

		this.form.size.copy(this.general.size);
		this.form.updateInterface();
	}

}
export {ShaderMaterialEditor};
