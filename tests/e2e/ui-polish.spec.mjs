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
 await toggle.click();await expect(sidebar).not.toHaveClass(/sidebar-compact/);
 await page.getByTestId('nav-group-FROTA').click();await expect(page.getByTestId('nav-fleet')).not.toBeVisible();
 await page.getByTestId('nav-group-FROTA').click();await expect(page.getByTestId('nav-fleet')).toBeVisible();
 await toggle.click();await page.reload();await page.getByTestId('password').fill('qa-ui-2026-password');await page.getByTestId('auth-submit').click();
 await expect(sidebar).toHaveClass(/sidebar-compact/);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Abrir navegação'}).click();await expect(page.getByTestId('nav-fleet')).toBeVisible();
 await page.getByTestId('nav-fleet').click();await expect(page.getByRole('heading',{name:'Frota e Máquinas',exact:false})).toBeVisible();
});
