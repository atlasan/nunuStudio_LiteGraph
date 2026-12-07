import {Component} from "../../../../components/Component.js";
import {InputMappingPanel} from "../../../form-snippet/InputMappingPanel.js";
import {Locale} from "../../../../locale/LocaleManager.js";
import {InputActions} from "../../../../../core/input/InputActions.js";
import {Action} from "../../../../history/action/Action.js";
import {TextArea} from "../../../../components/input/TextArea.js";
import {ButtonText} from "../../../../components/buttons/ButtonText.js";
import {ChangeAction} from "../../../../history/action/ChangeAction.js";
import {RendererConfigurationFormSnippet} from "../../../form-snippet/RendererConfigurationFormSnippet.js";
import {Editor} from "../../../../Editor.js";
import {TextBox} from "../../../../components/input/TextBox.js";
import {NumberBox} from "../../../../components/input/NumberBox.js";
import {CheckBox} from "../../../../components/input/CheckBox.js";
import {ObjectInspector} from "./ObjectInspector.js";

class InputActionsChange extends Action
{
	constructor(program, contexts)
	{
		super();
		this.program = program;
		this.before = program.inputActions.toJSON();
		this.after = contexts;
	}

	set(contexts)
	{
		this.program.inputActions.configure(contexts);
		Editor.updateObjectsViewsGUI();
		if (Editor.isSelected(this.program)) Editor.gui.inspector.updateValues();
	}

	apply() {this.set(this.after);}
	revert() {this.set(this.before);}
}

class ProgramInspector extends ObjectInspector 
{
	constructor(parent, object) 
	{
		super(parent, object);

		var self = this;

		// Program information
		this.form.addText(Locale.information);
		this.form.nextRow();

		// Author
		this.form.addText(Locale.author);
		this.author = new TextBox(this.form);
		this.author.position.set(50, 35);
		this.author.size.set(190, 18);
		this.author.updateInterface();
		this.author.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "author", self.author.getText()));
		});
		this.form.add(this.author);
		this.form.nextRow();
	
		// Version
		this.form.addText(Locale.version);
		this.version = new TextBox(this.form);
		this.version.size.set(100, 18);
		this.version.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "version", self.version.getText()));
		});
		this.form.add(this.version);
		this.form.nextRow();

		// Mouse lock
		this.lockPointer = new CheckBox(this.form);
		this.form.addText(Locale.lockPointer);
		this.lockPointer.size.set(18, 18);
		this.lockPointer.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "lockPointer", self.lockPointer.getValue()));
		});
		this.form.add(this.lockPointer);
		this.form.nextRow();
	
		// Handle pixel ratio
		this.handlePixelRatio = new CheckBox(this.form);
		this.form.addText(Locale.pixelRatio);
		this.handlePixelRatio.size.set(18, 18);
		this.handlePixelRatio.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "handlePixelRatio", self.handlePixelRatio.getValue()));
		});
		this.form.add(this.handlePixelRatio);
		this.form.nextRow();

		// AR
		this.form.addText(Locale.augmentedReality);
		this.form.nextRow();

		this.ar = new CheckBox(this.form);
		this.form.addText(Locale.enabled);
		this.ar.size.set(18, 18);
		this.ar.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "ar", self.ar.getValue()));
		});
		this.form.add(this.ar);
		this.form.nextRow();

		// VR
		this.form.addText(Locale.virtualReality);
		this.form.nextRow();

		// VR Enabled
		this.vr = new CheckBox(this.form);
		this.form.addText(Locale.enabled);
		this.vr.size.set(18, 18);
		this.vr.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "vr", self.vr.getValue()));
		});
		this.form.add(this.vr);
		this.form.nextRow();

		// VR Movement Scale
		this.form.addText(Locale.roomScale);
		this.vrScale = new NumberBox(this.form);
		this.vrScale.size.set(50, 18);
		this.vrScale.setRange(0, 1000);
		this.vrScale.setStep(0.05);
		this.vrScale.setOnChange(function()
		{
			Editor.addAction(new ChangeAction(self.object, "vrScale", self.vrScale.getValue()));
		});
		this.form.add(this.vrScale);
		this.form.nextRow();

		const mappingPanel = new Component(this.form);
		mappingPanel.size.set(0, 360);
		mappingPanel.element.style.cssText += ";overflow:auto;padding:7px;box-sizing:border-box;font-size:12px;";
		this.form.add(mappingPanel);
		this.form.nextRow();
		this.mappingEditor = new InputMappingPanel(mappingPanel.element, object, (mappings) => this.applyInputMappings(mappings));
		this.form.addText("Input Actions JSON (import/export)");
		this.form.nextRow();
		this.inputMappings = new TextArea(this.form);
		this.inputMappings.size.set(220, 180);
		this.inputMappings.element.setAttribute("aria-label", "Input action mappings");
		this.inputMappings.element.placeholder = '[{"name":"Gameplay","actions":[{"name":"Interact","type":"boolean","bindings":[{"device":"keyboard","key":69}]}]}]';
		this.form.add(this.inputMappings);
		this.form.nextRow();
		this.applyMappings = new ButtonText(this.form);
		this.applyMappings.setText("Apply input mappings");
		this.applyMappings.element.setAttribute("aria-label", "Apply input mappings");
		this.applyMappings.size.set(180, 22);
		this.applyMappings.setOnClick(() =>
		{
			try
			{
				this.applyInputMappings(JSON.parse(this.inputMappings.getText()));
				this.mappingStatus.setText("Input mappings applied.");
			}
			catch (error)
			{
				this.mappingStatus.setText(error.message);
			}
		});
		this.form.add(this.applyMappings);
		this.form.nextRow();
		this.mappingStatus = this.form.addText("", true);
		this.mappingStatus.element.setAttribute("role", "status");
		this.mappingStatus.element.setAttribute("aria-label", "Input mapping status");
		this.mappingStatus.size.set(220, 44);
		this.mappingStatus.element.style.whiteSpace = "normal";
		this.form.nextRow();

		// Rendering
		this.form.addText(Locale.rendering);
		this.form.nextRow();
		this.rendererConfig = new RendererConfigurationFormSnippet(this.form, object.rendererConfig);
	}

	/**
	 * Reveal an input action in the input mapping editor.
	 *
	 * @method showInputMapping
	 * @param {string} context Input context name. When empty, the first context that has the action is shown.
	 * @param {string} action Input action name.
	 */
	showInputMapping(context, action)
	{
		this.mappingEditor.show(context, action);
	}

	applyInputMappings(mappings)
	{
		const valid = new InputActions(mappings).toJSON();
		if (JSON.stringify(valid) !== JSON.stringify(this.object.inputActions.toJSON())) Editor.addAction(new InputActionsChange(this.object, valid));
	}

	updateInspector() 
	{
		super.updateInspector();
	
		this.inputMappings.setText(JSON.stringify(this.object.inputActions.toJSON(), null, 2));
		this.mappingEditor.render();
		this.author.setText(this.object.author);
		this.version.setText(this.object.version);
		this.lockPointer.setValue(this.object.lockPointer);
		this.handlePixelRatio.setValue(this.object.handlePixelRatio);
		this.ar.setValue(this.object.ar);
		this.vr.setValue(this.object.vr);
		this.vrScale.setValue(this.object.vrScale);

		this.rendererConfig.attach(this.object.rendererConfig);
	}

}

export {ProgramInspector};
