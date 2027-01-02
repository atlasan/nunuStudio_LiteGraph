# Gameplay integration

## Try it

Open **File → Examples → Behavior Examples → Interaction Playground — Rover Service Bay**,
then press **Run**. Use **WASD** or the **left stick** to drive. Click a gate with the left mouse button,
press **1 / 2**, or use the gamepad **left / right bumpers** to move the gates.
Click inside the Run view first if keyboard input is going to the editor. A closed gate blocks the rover.
Drive onto a lit pad to update the status line. Press the same gate button again
to close it, or reverse its motion while it is traveling.

Explore the scene tree in the editor:

| Object | Graph | What to try |
| --- | --- | --- |
| Gate A / Gate B shutter | **Service Gate** · 5 nodes | Change **Gate action**, **Open offset**, or **Travel time** in the Behavior inspector. Both shutters use the same graph with their own settings. The Slide node uses the shutter as its owner. |
| Pad A / Pad B | **Dock Sensor** · 4 nodes | Change the **Rover** binding or **Arrival message**. **On Proximity** reports entry once per visit and sends a typed scene event. |
| Rover Operator | **Drive the Rover** · 6 nodes | The operator possesses the rover at **Ready**. **Drive Possessed Object** reads the 2D movement action directly, using the rigidbody motor for collisions. |
| Dock Status (under the overview camera) | **Show Dock Status** · 3 nodes | **Set Text Sprite** updates only when a dock event arrives. |

The example uses editable nunuStudio scene objects and visual graphs. It has no
external assets or native scripts. The overview camera uses **Fit aspect** to
keep both bays in frame when the window narrows. Keyboard or a gamepad is needed
to play. To rebuild the bundled project from its source, run
`node scripts/generate-interaction-playground.mjs`; add `--check` to check it
without writing.

Select a LiteGraph Script in the scene tree to open its **Behavior** inspector:

- **Create Behavior** makes a project-owned definition from the current graph.
- **Attach Behavior** uses an existing definition with a fresh graph instance.
- **Update Definition** publishes the edited graph to its attached editor instances.
  Pending graph edits are not shared until this command is used.
- **Make Local Copy** retains the current graph, parameter declarations and overrides
  while detaching it from the shared definition.
- Parameter fields show defaults versus overrides. **Reset** removes an override.
  Object and asset parameters use UUID bindings with friendly names and diagnostics.

These commands, bindings, defaults, overrides and tick settings participate in project
undo/redo. Program saves retain definitions, instance settings and input mappings.
Copies carry a portable definition snapshot. When pasting into another project, a
matching destination definition wins; otherwise the pasted behavior becomes local.
Raw Scene Object bindings and declared object parameters remap with copied targets.

## Timing and lifetime

Existing projects default to **legacy** scheduling. Their variable-step physics and
scene update order are retained. The Scene inspector offers **phased** scheduling:

1. Program samples input once for all listeners.
2. Before Physics runs at 60 Hz, then physics and physics-transform synchronization.
3. After Physics runs once for that fixed step.
4. Frame update runs, followed by simple movement motors and Late Tick.
5. The engine renders the scene.

Catch-up is limited to five fixed steps; dropped time appears in runtime diagnostics.
The Ready event runs after scene object initialization and behavior startup. It does
not promise that asynchronous media has loaded; use the corresponding ready/loaded
outputs. Native JavaScript scripts keep their established lifecycle.

Behavior tick enablement gates frame and fixed phase callbacks. Tick intervals throttle
the regular graph update; phase nodes have their own interval controls. Function
subgraphs are invoked explicitly rather than receiving background phase callbacks.

Each running script has a lifetime scope. Stop, scene disposal, script removal and
removal of an ancestor or configured owner cancel its subscriptions and pending tasks.
Runtime spawns and owned material variants are released, while shared authored assets
are retained. Delay uses game time and pauses with the scene.

Graph Debug provides **Pause simulation**, **Step frame**, and **Toggle breakpoint**
for the selected node. A breakpoint pauses after the current scene update completes.
Breakpoints are those of LiteGraph's flow debugger, shared with the graph editor: F9 there, with
conditions, watches and the values of the stop in its Trace panel (Alt+T). They stay on this
computer and are never saved in the project. Events that come while stopped wait for the next step.
Stepping advances the whole scene by 1/60 second, including its fixed phases.
The bounded trace includes tick duration, scene events, node paths and failures.

## Behaviors, input, and communication

Definitions live in `Program.behaviors` as version-1 records with `id`, `name`, `graph`,
`parameters` and `events`. A parameter has a name, type and default; optional
`targetType` constrains object bindings. Supported types are boolean, number, string,
vec2/vec3/vec4, object and asset. Object/asset defaults and overrides are UUIDs or null.

`LiteGraphScript.behaviorId`, `behaviorOverrides` and `ownerUuid` identify an instance.
**Get Behavior Owner** returns the object receiving the behavior, usually the
script's parent. Script Context still exposes the script object as self.

Use **Get Parameter** for authored settings and bindings exposed in the Behavior
inspector. Use **Get Variable** and **Set Variable** for mutable play state. The
**Instance** scope is private to one running behavior; **Owner**, **Scene**, and
**Play Session** share state at those levels. These scopes keep their existing
serialized keys (`graph`, `object`, `scene`, `session`). Use **Save Slot** for
data that needs to survive reopening the project. Nodes such as **Toggle Slide**
and **On Proximity** own their internal state, so those interactions do not
require a separate variable.

Select the project root and open **Input mappings** to edit contexts, actions,
and device bindings. The **Find input mapping in Project Explorer** command on an
Input Action node brings you to the matching action, including a name supplied by
Get Parameter. Keep device bindings here so remapping and context priority are
applied once. Behaviors choose which action to listen to, either directly or through
an instance parameter. A mouse button on a boolean action can optionally target
an object: a click counts when the first visible hit belongs to that object or one
of its children. The Service Bay uses this for each gate entrance.

Contexts contain named
boolean, number or vec2 actions with keyboard, mouse, gamepad, touch and XR bindings. Context
priority and consumption are resolved before graphs run. All listeners read the same
frozen sample; remapping or disabling a context releases suppressed held actions.
Raw keyboard and mouse nodes remain available.

Touch bindings use contact or normalized canvas coordinates (`axis: "x"` or `"y"`).
XR bindings specify `hand` and either `action: "select"` / `"squeeze"` or an axis index.
Use **XR Input Pose** for ray or grip tracking and **XR Haptic Pulse** for devices
that expose a pulse actuator. Session changes detach listeners and release held actions.

```js
program.inputActions.configure([{
  name: "Gameplay", priority: 0, enabled: true,
  actions: [{name: "Interact", type: "boolean",
    bindings: [{device: "keyboard", key: 69},
               {device: "gamepad", button: 0, pad: 0}]}]
}]);
```

Use **Emit Behavior Event** and **On Behavior Event** for scene-scoped notifications.
They are delivered FIFO at the next scheduler boundary. Events emitted by listeners
wait for the following boundary. Definitions may declare `{name, type}` events;
conflicting declarations and mismatched payloads are rejected. Queues and pending
host tasks each have a 1024-entry limit. These safeguards are not a hostile-code sandbox.

Use **Expose Function Interface** to expose an existing synchronous Function node on
the owner, then **Call Behavior Interface** to invoke it on another object. This first
interface adapter maps the function's first data input/output and validates their
declared types. It rejects missing targets, asynchronous results and excessive call
depth. The runtime also exposes `registerInterface(scope, target, name, signature,
callback)` and `callInterface(target, name, value)` for explicit native adapters.

The graph toolbar supports **Extract Subgraph** and **Add Function Call**. Extraction
preserves the original connections; adding an explicit call is a separate operation
so encapsulation does not silently change when a graph executes.
**Compare Definition** summarizes changes to nodes and links. The diagnostics panel
offers an explicit execution-model correction for legacy metadata stored in the wrong field.

Open **Edit shared definition** in the Behavior inspector to author variables,
scene events, and state machines using forms. Use names such as `timesUsed` and
`gateOpened`. Right-click the corresponding Get Variable, Set Variable, Emit
Behavior Event, On Behavior Event, or State Machine node to choose a declaration.
Events may be picked from other behaviors in the same scene.

- An **instance variable** such as `timesUsed` has an initial value and a type.
  Get Variable reads that initial value until Set Variable changes it during Run.
  Each attached instance resets independently. Owner, Scene and Play Session
  variables remain shared by scope and can be created by writes as before.
- A **scene event** such as `gateOpened` carries a typed payload to listeners.
  Use it to notify unrelated behaviors, for example to update a sound or display.
- A **state machine** such as `Gate` can start at `Idle` and allow `Idle → Open`
  and `Open → Idle`. Connect the desired state to the node's Target input and
  trigger Transition. Entered and Exited expose the state names. The optional
  guard must be true before a transition runs.

Selecting a **Scene Object** node reveals its bound object in Project Explorer.
The same command is available in the node's context menu. A colored edge marks
the binding type, gray means unassigned, and red means the target is missing.

To tune a scalar or vector during preview, enable **Allow runtime edits** on
the parameter and use **Set Runtime Parameter**. **Apply runtime values** in Graph
Debug copies eligible values to the matching authored script in one undoable edit.

Possession supports one controller per controllable, lifetime-owned camera handoff,
and shared player/AI velocity commands. Simple motors integrate world-space movement;
rigidbody motors write velocity before simulation. Releasing possession clears commands.
First-person controls have an opt-in **Speed per second** setting; old projects retain
their existing per-update movement setting.

## Engine adapters and limits

- Scene Raycast queries visible render geometry; Overlap Sphere queries conservative
  render bounds. These are not exact Cannon collision-shape overlap queries.
- Audio settings/state expose readiness, volume, seek and observed completion;
  animation state exposes clips and completion/loop events.
- Apply Material Uniform writes declared numeric Shader Graph uniforms through owned
  per-object material copies. Existing texture nodes handle texture bindings.
- Activate Camera controls the scene's active cameras. Change Scene Safely defers
  the transition until the current update finishes.
- Save Slot stores project-scoped, versioned, bounded scalar/vector records in local
  storage. It rejects live engine objects and reports version mismatches.
- Behavior Delay, Tween and State provide explicit task and flow nodes. State nodes
  expose independent guarded enter/exit flows; mutually exclusive state orchestration
  is available through Behavior State Machine.
- Instantiate Template borrows project assets and creates independent object IDs,
  parameter bindings and graph state. It initializes supported subtrees before Ready and
  releases instance state on destroy or Stop. It supports groups, ordinary meshes,
  unit-scale physics objects, LiteGraph scripts, basic cameras, and audio with assigned
  resources. Skinned meshes, custom camera effects and native scripts require adapters.

Code, network, webcam and GPU capabilities appear in the node catalog and diagnostics.
The application still executes trusted project code in its host environment.

## Delivery status and remaining roadmap

The first playable behavior release is implemented, along with initial controller,
communication and engine-adapter work. The roadmap remains incremental:

- Remaining work includes visual state-machine authoring, character movement with
  grounding and slopes, richer animation blending, and additional UI bindings.
- Full call-stack stepping, per-node profiling and migrations beyond execution-model
  metadata remain open.
- The XR input tests use simulated browser events. Headset tracking and haptics, and
  template audio and camera cleanup, need further acceptance testing.
- Later packs: navigation/AI, dialogue, quests, procedural worlds and editor tools.

No historical project is silently migrated to phased timing or shared behavior assets.

## Verification

```sh
npm run test:static
npm run test:e2e -- test/e2e/litegraph --workers=2
```

Set `NUNU_TEST_FAST=1` for iterative browser runs with the unminified player.
The default test build continues to use the minified player.

The focused suites cover runtime lifetime/phase semantics, input actions and contexts,
controllers/motors, behavior instances/inspector/paste/playground, adapter validation,
legacy graph authoring, starter projects and standalone playback. Graphics parity
remains covered by the separate shader suites described in the integration guide.

For vehicle graphs that set velocity directly, tune **Contact friction** in the
Scene inspector to suit the motor. The Service Bay uses zero contact friction for
direct top-down steering; its static walls and kinematic shutters still collide.
