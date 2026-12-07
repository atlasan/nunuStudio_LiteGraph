/**
 * nunuStudio node types renamed after projects were saved with them, from the old type to the new one.
 *
 * Every type follows nunu/<domain>/<name> with a singular domain. Projects saved with an old type keep loading:
 * the node catalog registers each pair as an automatic LiteGraph node replacement, so the graph loader builds the
 * new type in place of the old one, with the same ports and properties. scripts/migrate-litegraph-node-types.mjs
 * rewrites stored projects and catalogs with the same table.
 *
 * This module has no imports so that Node.js tools can read it.
 *
 * @static
 * @property renamedNodeTypes
 * @type {Object}
 */
const renamedNodeTypes = Object.freeze({
	"nunu/context": "nunu/script/context",
	"nunu/events": "nunu/script/events",
	"nunu/keyboard": "nunu/input/keyboard",
	"nunu/mouse": "nunu/input/mouse",
	"nunu/lights/settings": "nunu/light/settings",
	"nunu/materials/color": "nunu/material/color",
	"nunu/materials/uniform_set": "nunu/material/uniform_apply",
	"nunu/object": "nunu/object/binding",
	"nunu/objects/delete": "nunu/object/delete",
	"nunu/objects/destroy_template": "nunu/object/destroy_template",
	"nunu/objects/find": "nunu/object/find",
	"nunu/objects/info": "nunu/object/info",
	"nunu/objects/instantiate": "nunu/object/instantiate",
	"nunu/objects/look_at": "nunu/object/look_at",
	"nunu/objects/proximity": "nunu/query/distance",
	"nunu/objects/spawn": "nunu/object/spawn",
	"nunu/objects/spawn_copy": "nunu/object/spawn_copy",
	"nunu/objects/visibility": "nunu/object/visibility",
	"nunu/objects/world_transform": "nunu/object/world_transform",
	"nunu/position_set": "nunu/transform/position_set",
	"nunu/rotate": "nunu/transform/rotate",
	"nunu/translate": "nunu/transform/translate",
	"nunu/transform_get": "nunu/transform/get",
	"nunu/transform_set": "nunu/transform/set"
});

/**
 * Inputs renamed together with a node type, by old type: old input name to new input name.
 *
 * LiteGraph carries links over by slot name, so a renamed input needs an entry here or its link is dropped on load.
 *
 * @static
 * @property renamedNodeInputs
 * @type {Object}
 */
const renamedNodeInputs = Object.freeze({"nunu/position_set": Object.freeze({vec3: "position"})});

export {renamedNodeTypes, renamedNodeInputs};
