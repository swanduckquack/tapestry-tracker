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

  it('should default to Amigurumi 3D mode and allow switching to Tapestry Tracker', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand-name')?.textContent).toContain('Amigurumi 3D');

    fixture.componentInstance.appMode.set('tapestry');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(compiled.querySelector('.brand-name')?.textContent).toContain('Tapestry Tracker');
    expect(compiled.querySelector('h1')?.textContent).toContain('Import a Pixel Stitch pattern');
  });
});
