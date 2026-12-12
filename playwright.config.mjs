import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir:'browser-tests',
  workers:1,
  timeout:90000,
  use:{ browserName:'chromium', headless:true, viewport:{width:1440,height:1000} }
});
