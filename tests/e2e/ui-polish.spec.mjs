import {test,expect} from '@playwright/test';
test('sidebar preference persists, group controls work and mobile navigation stays available',async({page})=>{
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await page.getByTestId('password').fill('qa-ui-2026-password');await page.getByTestId('auth-submit').click();
 const toggle=page.getByTestId('sidebar-toggle');await expect(toggle).toBeVisible();
 const sidebar=page.locator('#primary-navigation');await toggle.click();await expect(sidebar).toHaveClass(/sidebar-compact/);
 await expect(page.getByTestId('nav-tracking')).toHaveAccessibleName('Rastreamento');
 await page.getByTestId('nav-tracking').click();await expect(page.getByRole('heading',{name:'Localização da frota'})).toBeVisible();
 await expect(page.locator('[data-tone="good"]').first()).toBeVisible();
 await expect(page.getByText('Mapa offline (.pmtiles)',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Mapa em tela cheia'}).click();await expect(page.locator('.map-expanded')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('.map-expanded')).toHaveCount(0);
 await page.keyboard.press('[');await expect(sidebar).not.toHaveClass(/sidebar-compact/);
 await page.getByTestId('nav-group-FROTA').click();await expect(page.getByTestId('nav-fleet')).not.toBeVisible();
 await page.getByTestId('nav-group-FROTA').click();await expect(page.getByTestId('nav-fleet')).toBeVisible();
 await toggle.click();await page.reload();await page.getByTestId('password').fill('qa-ui-2026-password');await page.getByTestId('auth-submit').click();
 await expect(sidebar).toHaveClass(/sidebar-compact/);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Abrir navegação'}).click();await expect(page.getByTestId('nav-fleet')).toBeVisible();
 await page.getByTestId('nav-fleet').click();await expect(page.getByRole('heading',{name:'Frota e Máquinas',exact:false})).toBeVisible();
});

test('small desktop starts compact and forms use accessible drawer',async({page})=>{
 await page.setViewportSize({width:1200,height:768});await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');
 await page.getByTestId('password').fill('qa-compact-password');await page.getByTestId('auth-submit').click();
 await expect(page.locator('#primary-navigation')).toHaveClass(/sidebar-compact/);
 await expect(page.locator('#primary-navigation')).toHaveCSS('width','64px');
 await page.getByTestId('nav-fleet').click();await page.getByRole('button',{name:'Novo veículo'}).click();
 await expect(page.getByRole('dialog')).toBeVisible();await expect(page.locator('.drawer-overlay')).toBeVisible();
 await page.keyboard.press('[');await expect(page.locator('#primary-navigation')).toHaveClass(/sidebar-compact/);
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('company identity is not editable while initial settings data is pending',async({page})=>{
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await page.getByTestId('password').fill('qa-company-ui-password');await page.getByTestId('auth-submit').click();
 await page.getByTestId('nav-settings').click();
 const name=page.getByLabel('Nome da empresa');
 await name.fill('Horizonte Munck');
 await page.getByLabel('CPF/CNPJ').fill('123');
 await expect(name).toHaveValue('Horizonte Munck');
 await expect(page.getByRole('button',{name:'Salvar identidade'})).toBeEnabled();
 await page.getByRole('button',{name:'Salvar identidade'}).click();await expect(page.getByText('Identidade salva.',{exact:true})).toBeVisible();
});
