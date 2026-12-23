const path = require('node:path');
const esbuild = require('esbuild');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const cropDir = path.join(process.cwd(), 'presets/exhibition-preset');
const fs = require('node:fs');
const image = fs.readFileSync(path.resolve('apps/docs/public/exhibition-fullpage.png'));
async function main() {
  const build = await esbuild.build({
    stdin: {
      contents: fs.readFileSync(path.join(__dirname, 'fixture.tsx'), 'utf8'),
      loader: 'tsx',
      resolveDir: cropDir,
    },
    bundle: true,
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'fixture',
        setup(build) {
          build.onResolve({ filter: /^@manifest-editor\/(components|shell|editors)$/ }, ({ path }) => ({
            path,
            namespace: 'fixture',
          }));
          build.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
            loader: 'tsx',
            resolveDir: cropDir,
            contents: path.endsWith('/shell')
              ? 'export const useEditor=()=>window.cropEditor;'
              : path.endsWith('/editors')
              ? 'export const MediaEditor=({additionalSections})=> <>{additionalSections[0].children}</>;'
              : 'export const ActionButton=({children,onPress})=><button onClick={onPress}>{children}</button>; export const Modal=({children})=><div role="dialog">{children}</div>;',
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
  });
  try {
    for (const [rotation, expected] of [
      [90, '100,0,900,350'],
      [270, '0,200,400,600'],
    ]) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
      page.on('pageerror', (error) => console.error(error));
      page.on('console', (message) => {
        if (message.type() === 'error') console.error(message.text());
      });
      page.setDefaultTimeout(6000);
      await page.route('https://local.test/**', (route) =>
        route.fulfill({
          contentType: 'image/png',
          headers: { 'access-control-allow-origin': '*' },
          body: image,
        })
      );
      await page.setContent(`<style>
        body{margin:0} #parent{width:350px;height:230px}
        [role="dialog"]{position:fixed;top:60px;left:371px;width:700px;height:700px;background:#fff;z-index:100;padding:8px}
        .relative.min-h-0.flex-1{position:relative;height:620px;overflow:hidden}
        .absolute{position:absolute}.inset-0{inset:0}.bottom-3{bottom:12px}.right-3{right:12px}.z-20{z-index:20}
        .atlas-auto{width:100%;height:100%}
      </style><div id="root"></div>`);
      await page.evaluate((rotation) => {
        window.cropRotation = String(rotation);
      }, rotation);
      await page.addScriptTag({ content: build.outputFiles[0].text });
      await page.waitForFunction(
        () => window.parentRuntime?.getReadyState().ready && window.parentRuntime.world.getObjects().length > 0
      );
      await page.evaluate(() => window.parentRuntime.setViewport({ x: 123, y: 64, width: 200, height: 180 }));
      await page.waitForFunction(() => window.parentRuntime.target[1] === 123 && window.parentRuntime.target[2] === 64);
      const parentBefore = await page.evaluate(() => Array.from(window.parentRuntime.target));
      const open = () => page.getByRole('button', { name: 'Edit crop', exact: true }).click();
      const dialog = page.getByRole('dialog');
      const preview = dialog.locator('button[title="Change crop"]');
      const change = () => dialog.getByRole('button', { name: 'Change crop', exact: true }).last().click();
      const edge = dialog.locator('[title="south-east"]');
      const read = () =>
        page.evaluate(() => ({
          region: window.readRegion(),
          history: window.cropVault.history.getState(),
          target: Array.from(window.parentRuntime.target),
          selected: window.cropEditor.ref().id,
        }));
      const drag = async () => {
        await edge.waitFor({ state: 'visible' });
        const b = await edge.boundingBox();
        const x = b.x + b.width / 2,
          y = b.y + b.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(1059, 711, { steps: 12 });
        await page.mouse.up();
        await page.waitForTimeout(100);
      };
      const before = await read();
      await open();
      await preview.waitFor({ state: 'visible' });
      const originalBounds = await preview.boundingBox();
      await change();
      await drag();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(await read(), before);
      assert.deepEqual(parentBefore, before.target);
      await open();
      await preview.waitFor({ state: 'visible' });
      const reopened = await preview.boundingBox();
      assert.ok(Math.abs(originalBounds.x - reopened.x) < 2 && Math.abs(originalBounds.y - reopened.y) < 2);
      await change();
      await drag();
      await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      const after = await read();
      assert.equal(after.region, expected);
      assert.deepEqual(after.target, before.target);
      assert.equal(after.selected, before.selected);
      assert.equal(after.history.undo.length, before.history.undo.length + 1);
      await open();
      await preview.waitFor({ state: 'visible' });
      assert.ok((await preview.boundingBox()).width > originalBounds.width);
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.evaluate(() => window.cropVault.undo());
      assert.equal((await read()).region, before.region);
      console.log(rotation, before.region, expected, before.history.undo.length, after.history.undo.length);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
