/* Native case-sensitive payload selection: no shell, registry, unpacking or elevation.
   A Unicode path, including an ordinary space, is a single argv item. */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>
#include <stdio.h>
#define CAP 32768
static wchar_t dir[CAP], node[CAP], launch[CAP], args[CAP], bindir[CAP], oldpath[CAP], newpath[CAP];
static int explain(const wchar_t *s) {MessageBoxW(NULL,s,L"Design Harness",MB_OK|MB_ICONERROR);return 2;}
static int combine(wchar_t *out,const wchar_t *base,const wchar_t *rel) {
    return swprintf(out,CAP,L"%ls\\%ls",base,rel)>0;
}
int WINAPI wWinMain(HINSTANCE i,HINSTANCE prev,LPWSTR ignored,int show) {
    (void)i; (void)prev; (void)ignored; (void)show;
    const DWORD n=GetModuleFileNameW(NULL,dir,CAP);
    if(!n||n>=CAP)return explain(L"Non riesco a trovare la cartella di Design Harness.");
    wchar_t *last=wcsrchr(dir,L'\\');if(!last)return explain(L"Percorso non valido.");*last=0;
    if(!combine(bindir,dir,L"node_modules\\@design-harness-local\\win32-x64\\bin")||
       !combine(node,bindir,L"node.exe")||!combine(launch,dir,L"node_modules\\@design-harness-local\\launcher\\launcher.mjs")||
       swprintf(args,CAP,L"\"%ls\" \"%ls\" desktop",node,launch)<=0)
        return explain(L"Percorso troppo lungo. Estrai la cartella in un percorso locale pi\u00f9 breve.");
    DWORD env=GetEnvironmentVariableW(L"PATH",oldpath,CAP);
    if(env>=CAP||swprintf(newpath,CAP,L"%ls;%ls",bindir,oldpath)<=0||!SetEnvironmentVariableW(L"PATH",newpath))
        return explain(L"Non riesco a preparare il percorso locale del runtime; nessuna modifica al sistema.");
    STARTUPINFOW si={0}; si.cb=sizeof(si);PROCESS_INFORMATION pi={0};
    if(!CreateProcessW(node,args,NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,dir,&si,&pi))
        return explain(L"Runtime non avviato. Estrai tutto lo ZIP in una cartella nuova. Non disattivare le protezioni di Windows.");
    CloseHandle(pi.hThread);
    DWORD code=2; if(WaitForSingleObject(pi.hProcess,INFINITE)==WAIT_OBJECT_0)GetExitCodeProcess(pi.hProcess,&code);
    CloseHandle(pi.hProcess);
    if(code!=0)return explain(L"La finestra non si \u00e8 aperta correttamente. Apri Verifica componenti.cmd e consulta LEGGIMI-WINDOWS.md. I progetti non sono stati rimossi.");
    return 0;
}
