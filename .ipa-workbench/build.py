import json, pathlib, subprocess, shutil, zipfile, plistlib, sys
root = pathlib.Path.cwd()
state = root / '.ipa-workbench'
config = json.loads((state / 'config.json').read_text())
def run(args):
    with (state / 'build.log').open('a') as log:
        result = subprocess.run(args, cwd=root, stdout=log, stderr=subprocess.STDOUT)
    if result.returncode:
        print((state / 'build.log').read_text()[-18000:])
        raise SystemExit(result.returncode)
kind, path = config['kind'], config['path']
if kind == 'swift':
    swift = list(root.rglob('*.swift'))
    if not any('@main' in f.read_text(errors='replace') or '@UIApplicationMain' in f.read_text(errors='replace') for f in swift):
        raise SystemExit('Swift source needs an @main SwiftUI App or UIApplication entry point.')
    spec = {'name':'UploadedApp','options':{'deploymentTarget':{'iOS':'16.0'}},'targets':{'UploadedApp':{'type':'application','platform':'iOS','sources':[{'path':'..','excludes':['.git','.ipa-workbench']}],'settings':{'base':{'PRODUCT_BUNDLE_IDENTIFIER':config['bundle'],'GENERATE_INFOPLIST_FILE':'YES','INFOPLIST_KEY_UILaunchScreen_Generation':'YES','TARGETED_DEVICE_FAMILY':'1,2'}}}}}
    (state / 'project.json').write_text(json.dumps(spec))
    run(['xcodegen','generate','--spec',str(state / 'project.json'),'--project',str(state)])
    path, kind = '.ipa-workbench/UploadedApp.xcodeproj', 'project'
elif kind == 'spec':
    spec = pathlib.Path(path)
    run(['xcodegen','generate','--spec',str(spec),'--project',str(spec.parent)])
    projects = list(spec.parent.glob('*.xcodeproj'))
    if not projects: raise SystemExit('XcodeGen did not produce an Xcode project.')
    path, kind = str(projects[0]), 'project'
flag = '-workspace' if kind == 'workspace' else '-project'
scheme = config.get('scheme','').strip()
if not scheme:
    result = subprocess.run(['xcodebuild',flag,path,'-list','-json'],capture_output=True,text=True,check=True)
    data = json.loads(result.stdout)
    schemes = next(iter(data.values())).get('schemes',[])
    if not schemes: raise SystemExit('No build scheme found. Share an iOS app scheme in Xcode or enter one in Workbench.')
    scheme = schemes[0]
derived = state / 'DerivedData'
run(['xcodebuild',flag,path,'-scheme',scheme,'-configuration','Release','-sdk','iphoneos','-destination','generic/platform=iOS','-derivedDataPath',str(derived),'CODE_SIGNING_ALLOWED=NO','PRODUCT_BUNDLE_IDENTIFIER='+config['bundle'],'build'])
apps = list((derived / 'Build/Products/Release-iphoneos').glob('*.app'))
if len(apps) != 1: raise SystemExit('Expected one iOS application. Choose its app scheme and build again.')
app = apps[0]
with (app / 'Info.plist').open('rb') as stream: info = plistlib.load(stream)
if info.get('CFBundleSupportedPlatforms') != ['iPhoneOS']: raise SystemExit('The output is not an iPhoneOS device app.')
output = state / 'output'
payload = output / 'Payload'
payload.mkdir(parents=True,exist_ok=True)
shutil.copytree(app,payload / app.name,symlinks=True)
ipa = output / (app.stem+'-unsigned.ipa')
with zipfile.ZipFile(ipa,'w',zipfile.ZIP_DEFLATED) as archive:
    for file in payload.rglob('*'):
        if file.is_file(): archive.write(file,file.relative_to(output))
print('Created',ipa)
