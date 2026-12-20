import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should default to Tapestry Tracker and allow switching to Amigurumi 3D', async () => {
    localStorage.removeItem('tapestry_startup_mode');
    localStorage.removeItem('tapestry_last_app_mode');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand-name')?.textContent).toContain('Tapestry Tracker');
    expect(compiled.querySelector('h1')?.textContent).toContain('Import a Pixel Stitch pattern');

    fixture.componentInstance.appMode.set('amigurumi');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(compiled.querySelector('.brand-name')?.textContent).toContain('Amigurumi 3D');
  });
});
