bl_info={"name":"Lumquo Scene Builder","author":"Lumquo AI","version":(0,1,0),"blender":(4,2,0),"location":"View3D > Sidebar > Lumquo","description":"Build reviewed declarative scene plans without executing scripts","category":"3D View"}
import bpy,json,math,os,re,urllib.request,urllib.error
from bpy.props import StringProperty
from bpy.types import Operator,Panel,PropertyGroup,AddonPreferences
MAX_FILE_BYTES=256*1024
MAX_OBJECTS=100
ALLOWED_PRIMITIVES={"CUBE","UV_SPHERE","ICO_SPHERE","CYLINDER","CONE","PLANE"}
NAME_RE=re.compile(r"^[A-Za-z0-9 _.-]{1,64}$")
HEX_RE=re.compile(r"^#[0-9A-Fa-f]{6}$")
def number(v,label,lo,hi):
    if isinstance(v,bool) or not isinstance(v,(int,float)): raise ValueError(f"{label} must be numeric")
    v=float(v)
    if not math.isfinite(v) or v<lo or v>hi: raise ValueError(f"{label} outside allowed range")
    return v
def validate_plan(p):
    if not isinstance(p,dict) or p.get("schema_version")!=1: raise ValueError("Expected schema_version 1")
    if set(p)-{"schema_version","name","objects"}: raise ValueError("Unsupported top-level field")
    scene=p.get("name","Lumquo Scene")
    if not isinstance(scene,str) or not NAME_RE.fullmatch(scene): raise ValueError("Invalid scene name")
    items=p.get("objects")
    if not isinstance(items,list) or not 1<=len(items)<=MAX_OBJECTS: raise ValueError(f"Plan must contain 1–{MAX_OBJECTS} objects")
    result=[]; names=set()
    for i,x in enumerate(items):
        if not isinstance(x,dict) or set(x)-{"name","primitive","location","rotation_degrees","scale","material"}: raise ValueError(f"Invalid fields in object {i+1}")
        name,prim=x.get("name"),x.get("primitive")
        if not isinstance(name,str) or not NAME_RE.fullmatch(name) or name in names: raise ValueError(f"Invalid/duplicate object name at {i+1}")
        names.add(name)
        if prim not in ALLOWED_PRIMITIVES: raise ValueError(f"Unsupported primitive for {name}")
        vectors={}
        for key,default,lo,hi in (("location",[0,0,0],-1000,1000),("rotation_degrees",[0,0,0],-3600,3600),("scale",[1,1,1],.01,100)):
            v=x.get(key,default)
            if not isinstance(v,list) or len(v)!=3: raise ValueError(f"{name}.{key} must have 3 values")
            vectors[key]=tuple(number(n,f"{name}.{key}",lo,hi) for n in v)
        m=x.get("material"); clean=None
        if m is not None:
            if not isinstance(m,dict) or set(m)-{"name","base_color","metallic","roughness"}: raise ValueError(f"Invalid material on {name}")
            mn=m.get("name",name+" Material"); color=m.get("base_color","#B8C7D9")
            if not isinstance(mn,str) or not NAME_RE.fullmatch(mn) or not isinstance(color,str) or not HEX_RE.fullmatch(color): raise ValueError(f"Invalid material name/color on {name}")
            clean={"name":mn,"base_color":color,"metallic":number(m.get("metallic",0),name+".metallic",0,1),"roughness":number(m.get("roughness",.5),name+".roughness",0,1)}
        result.append({"name":name,"primitive":prim,**vectors,"material":clean})
    return scene,result
def rgba(h):
    s=h.lstrip("#"); return tuple(int(s[i:i+2],16)/255 for i in (0,2,4))+(1.0,)
def create_obj(x):
    before=set(bpy.data.objects)
    try:
        p=x["primitive"]
        if p=="CUBE": bpy.ops.mesh.primitive_cube_add()
        elif p=="UV_SPHERE": bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=16)
        elif p=="ICO_SPHERE": bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2)
        elif p=="CYLINDER": bpy.ops.mesh.primitive_cylinder_add(vertices=32)
        elif p=="CONE": bpy.ops.mesh.primitive_cone_add(vertices=32)
        elif p=="PLANE": bpy.ops.mesh.primitive_plane_add()
        else: raise ValueError("Unsupported primitive")
        o=bpy.context.object
        if o is None or o in before: raise RuntimeError("Blender did not create a new mesh object")
        o["lumquo_primitive"]=p
        o.name=x["name"]; o.location=x["location"]; o.rotation_euler=tuple(math.radians(v) for v in x["rotation_degrees"]); o.scale=x["scale"]
        m=x["material"]
        if m:
            mat=bpy.data.materials.get(m["name"]) or bpy.data.materials.new(m["name"]); c=rgba(m["base_color"]); mat.diffuse_color=c; mat.use_nodes=True
            bsdf=mat.node_tree.nodes.get("Principled BSDF")
            if bsdf: bsdf.inputs["Base Color"].default_value=c; bsdf.inputs["Metallic"].default_value=m["metallic"]; bsdf.inputs["Roughness"].default_value=m["roughness"]
            o.data.materials.append(mat)
        return o
    except Exception:
        for created in set(bpy.data.objects)-before:
            bpy.data.objects.remove(created,do_unlink=True)
        raise
def color_hex(color):
    channels=[]
    for value in color[:3]:
        v=max(0.0,min(1.0,float(value)))
        channels.append(int(round(v*255)))
    return "#"+"".join(f"{v:02X}" for v in channels)
def selected_scene_plan(objects,scene_name):
    if not objects or len(objects)>MAX_OBJECTS: raise ValueError(f"Select 1–{MAX_OBJECTS} Lumquo primitive objects")
    items=[]
    for obj in objects:
        primitive=obj.get("lumquo_primitive")
        if primitive not in ALLOWED_PRIMITIVES or obj.type!="MESH":
            raise ValueError(f"{obj.name} was not created by Lumquo Scene Builder")
        material=None
        if obj.data.materials and obj.data.materials[0]:
            mat=obj.data.materials[0]
            bsdf=mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes and mat.node_tree else None
            color=bsdf.inputs["Base Color"].default_value if bsdf else mat.diffuse_color
            metallic=bsdf.inputs["Metallic"].default_value if bsdf else 0
            roughness=bsdf.inputs["Roughness"].default_value if bsdf else .5
            material={"name":mat.name,"base_color":color_hex(color),"metallic":float(metallic),"roughness":float(roughness)}
        world_location,world_rotation,world_scale=obj.matrix_world.decompose()
        scale=[float(v) for v in world_scale]
        if any(value<=0 for value in scale):
            raise ValueError(f"{obj.name} has a mirrored or zero world scale; apply transforms first")
        items.append({"name":obj.name,"primitive":primitive,
            "location":[float(v) for v in world_location],
            "rotation_degrees":[math.degrees(float(v)) for v in world_rotation.to_euler()],
            "scale":scale,"material":material})
    safe_scene_name=re.sub(r"[^A-Za-z0-9 _.-]","_",scene_name)[:64].strip() or "Lumquo Scene"
    plan={"schema_version":1,"name":safe_scene_name,"objects":items}
    validate_plan(plan)
    return plan

LOCAL_BRIDGE_URL="http://127.0.0.1:8765"
def local_bridge_request(context,path,method="GET",body=None):
    addon=context.preferences.addons.get(__name__)
    token=addon.preferences.local_token if addon else ""
    if not token or len(token)<40: raise ValueError("Set the local bridge token in Blender add-on preferences.")
    payload=json.dumps(body,allow_nan=False).encode("utf-8") if body is not None else None
    headers={"X-Lumquo-Local-Token":token,"Accept":"application/json"}
    if payload is not None: headers["Content-Type"]="application/json"
    request=urllib.request.Request(LOCAL_BRIDGE_URL+path,data=payload,headers=headers,method=method)
    try:
        with urllib.request.urlopen(request,timeout=30) as response:
            raw=response.read(MAX_FILE_BYTES*2)
    except urllib.error.HTTPError as error:
        raise ValueError("Local Lumquo bridge returned HTTP "+str(error.code)) from error
    result=json.loads(raw.decode("utf-8"))
    if not isinstance(result,dict): raise ValueError("Invalid local bridge response")
    if result.get("error"): raise ValueError(str(result["error"]))
    return result

class LUMQUO_AddonPreferences(AddonPreferences):
    bl_idname=__name__
    local_token:StringProperty(name="Local bridge token",subtype="PASSWORD")
    def draw(self,context):
        self.layout.label(text="Paste the token printed by the Lumquo companion serve command.")
        self.layout.prop(self,"local_token")

class LUMQUO_OT_pull_live(Operator):
    bl_idname="lumquo.pull_live"; bl_label="Pull Scene Plans from Lumquo"; bl_options={"REGISTER","UNDO"}
    def invoke(self,context,event):
        return context.window_manager.invoke_props_dialog(self,width=420)
    def draw(self,context):
        self.layout.label(text="Download reviewed scene plans from the paired Lumquo project?")
        self.layout.label(text="Each plan is imported into a new collection; existing objects are not replaced.")
    def execute(self,context):
        created=[]; collections=[]
        try:
            result=local_bridge_request(context,"/v1/scene-plans")
            plans=result.get("scene_plans")
            if not isinstance(plans,list) or not plans: raise ValueError("No scene plans are available in Lumquo.")
            if len(plans)>50: raise ValueError("Too many scene plans returned.")
            for entry in plans:
                if not isinstance(entry,dict): raise ValueError("Invalid scene plan response.")
                scene,items=validate_plan(entry.get("plan"))
                collection=bpy.data.collections.new((scene+" "+str(entry.get("version",""))).strip()[:64])
                context.scene.collection.children.link(collection); collections.append(collection)
                for item in items:
                    obj=create_obj(item)
                    for old in list(obj.users_collection): old.objects.unlink(obj)
                    collection.objects.link(obj); created.append(obj)
                collection["lumquo_artifact_id"]=str(entry.get("id",""))
            self.report({"INFO"},"Imported "+str(len(plans))+" scene plan(s) as new collections.")
            return {"FINISHED"}
        except Exception as error:
            for obj in created:
                if obj.name in bpy.data.objects: bpy.data.objects.remove(obj,do_unlink=True)
            for collection in collections:
                if collection.name in bpy.data.collections: bpy.data.collections.remove(collection)
            self.report({"ERROR"},str(error)); return {"CANCELLED"}

class LUMQUO_OT_push_live(Operator):
    bl_idname="lumquo.push_live"; bl_label="Send Selected to Lumquo"; bl_options={"REGISTER"}
    def invoke(self,context,event):
        return context.window_manager.invoke_props_dialog(self,width=420)
    def draw(self,context):
        self.layout.label(text="Upload selected Lumquo-created primitives as a new artifact revision?")
        self.layout.label(text="Only allowlisted primitive geometry and material properties are transferred.")
    def execute(self,context):
        try:
            plan=selected_scene_plan(context.selected_objects,context.scene.name)
            result=local_bridge_request(context,"/v1/scene-plans","POST",{"name":plan["name"],"plan":plan})
            artifact=result.get("artifact",{})
            self.report({"INFO"},"Sent scene plan to Lumquo (version "+str(artifact.get("version","new"))+").")
            return {"FINISHED"}
        except Exception as error:
            self.report({"ERROR"},str(error)); return {"CANCELLED"}

class LUMQUO_PG_settings(PropertyGroup):
    plan_path:StringProperty(name="Scene plan",subtype="FILE_PATH")
    export_path:StringProperty(name="Export plan",subtype="FILE_PATH")
class LUMQUO_OT_build_scene(Operator):
    bl_idname="lumquo.build_scene"; bl_label="Validate & Build Scene"; bl_options={"REGISTER","UNDO"}
    def execute(self,context):
        path=bpy.path.abspath(context.scene.lumquo_settings.plan_path)
        try:
            if not path or not os.path.isfile(path): raise ValueError("Choose an existing JSON scene plan")
            if os.path.getsize(path)>MAX_FILE_BYTES: raise ValueError("Plan exceeds 256 KB")
            with open(path,"r",encoding="utf-8") as f: plan=json.load(f)
            scene,items=validate_plan(plan)
        except (OSError,UnicodeError,json.JSONDecodeError,ValueError) as e:
            self.report({"ERROR"},str(e)); return {"CANCELLED"}
        col=bpy.data.collections.new(scene); context.scene.collection.children.link(col); made=[]
        try:
            for item in items:
                obj=create_obj(item)
                for old in list(obj.users_collection): old.objects.unlink(obj)
                col.objects.link(obj); made.append(obj)
        except Exception as e:
            for obj in made: bpy.data.objects.remove(obj,do_unlink=True)
            bpy.data.collections.remove(col); self.report({"ERROR"},f"Build rolled back: {e}"); return {"CANCELLED"}
        self.report({"INFO"},f"Created {len(made)} objects in {scene}. Save the .blend file when ready."); return {"FINISHED"}
class LUMQUO_OT_export_scene(Operator):
    bl_idname="lumquo.export_scene"; bl_label="Export Selected to Lumquo"; bl_options={"REGISTER"}
    def execute(self,context):
        path=bpy.path.abspath(context.scene.lumquo_settings.export_path)
        try:
            if not path or not path.lower().endswith(".json"): raise ValueError("Choose an output path ending in .json")
            if os.path.exists(path): raise ValueError("That file already exists. Choose a new filename to avoid overwriting it.")
            plan=selected_scene_plan(context.selected_objects,context.scene.name)
            payload=json.dumps(plan,indent=2,allow_nan=False)+"\n"
            if len(payload.encode("utf-8"))>MAX_FILE_BYTES: raise ValueError("Export exceeds 256 KB")
            parent=os.path.dirname(path)
            if parent and not os.path.isdir(parent): raise ValueError("Choose an existing output folder")
            with open(path,"x",encoding="utf-8",newline="\n") as f: f.write(payload)
        except (OSError,UnicodeError,ValueError,TypeError) as e:
            self.report({"ERROR"},str(e)); return {"CANCELLED"}
        self.report({"INFO"},f"Exported {len(plan['objects'])} Lumquo objects. Import the JSON into your Lumquo project."); return {"FINISHED"}
class LUMQUO_PT_scene_builder(Panel):
    bl_label="Lumquo Scene Builder"; bl_idname="LUMQUO_PT_scene_builder"; bl_space_type="VIEW_3D"; bl_region_type="UI"; bl_category="Lumquo"
    def draw(self,context):
        l=self.layout; l.label(text="Import a reviewed Lumquo JSON plan."); l.prop(context.scene.lumquo_settings,"plan_path"); l.operator("lumquo.build_scene",icon="OUTLINER_OB_MESH"); l.separator(); l.label(text="Return selected Lumquo objects to Lumquo."); l.prop(context.scene.lumquo_settings,"export_path"); l.operator("lumquo.export_scene",icon="EXPORT"); l.separator(); l.label(text="Live connection (start Lumquo companion first).",icon="LINKED"); l.operator("lumquo.pull_live",icon="IMPORT"); l.operator("lumquo.push_live",icon="EXPORT"); l.separator(); l.label(text="Allowlisted primitives only.",icon="SHIELD"); l.label(text="No scripts or shell commands run.")
CLASSES=(LUMQUO_AddonPreferences,LUMQUO_PG_settings,LUMQUO_OT_build_scene,LUMQUO_OT_export_scene,LUMQUO_OT_pull_live,LUMQUO_OT_push_live,LUMQUO_PT_scene_builder)
def register():
    for c in CLASSES: bpy.utils.register_class(c)
    bpy.types.Scene.lumquo_settings=bpy.props.PointerProperty(type=LUMQUO_PG_settings)
def unregister():
    if hasattr(bpy.types.Scene,"lumquo_settings"): del bpy.types.Scene.lumquo_settings
    for c in reversed(CLASSES): bpy.utils.unregister_class(c)
if __name__=="__main__": register()
