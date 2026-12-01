param([int]$OwnPid = 0)
# Processo auxiliar que fica aberto e envia teclas/texto para a janela ativa.
# Comandos recebidos pela entrada padrão, um por linha:
#   K 17,16,83        -> combinação de teclas (VKs)
#   T <base64 utf8>   -> digitar texto
#   P                 -> ping
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class DeckKeys {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);

  const uint KEYUP = 2, EXTENDED = 1, UNICODE = 4;
  static IntPtr last = IntPtr.Zero;
  static uint own = 0;

  public static void Init(uint ownPid) {
    own = ownPid;
    var t = new Thread(() => {
      while (true) {
        try {
          IntPtr h = GetForegroundWindow();
          uint p; GetWindowThreadProcessId(h, out p);
          if (h != IntPtr.Zero && p != own) last = h;
        } catch {}
        Thread.Sleep(80);
      }
    });
    t.IsBackground = true;
    t.Start();
  }

  static bool IsExtended(ushort vk) {
    switch (vk) {
      case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: case 0x27: case 0x28:
      case 0x2D: case 0x2E: case 0x5B: case 0x5C: case 0x5D: case 0x6F: case 0x90: case 0x2C:
      case 0xAD: case 0xAE: case 0xAF: case 0xB0: case 0xB1: case 0xB2: case 0xB3:
        return true;
    }
    return false;
  }

  static INPUT Key(ushort vk, bool up) {
    var i = new INPUT(); i.type = 1;
    i.u.ki.wVk = vk;
    i.u.ki.wScan = (ushort)MapVirtualKey(vk, 0);
    i.u.ki.dwFlags = (up ? KEYUP : 0) | (IsExtended(vk) ? EXTENDED : 0);
    return i;
  }

  static INPUT Uni(char c, bool up) {
    var i = new INPUT(); i.type = 1;
    i.u.ki.wVk = 0; i.u.ki.wScan = c;
    i.u.ki.dwFlags = UNICODE | (up ? KEYUP : 0);
    return i;
  }

  static void Send(INPUT[] arr) { SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))); }

  // Se o deck estiver com o foco, devolve o foco para a última janela usada.
  public static void EnsureTarget() {
    IntPtr h = GetForegroundWindow();
    uint p; GetWindowThreadProcessId(h, out p);
    if (p == own && last != IntPtr.Zero && IsWindow(last)) {
      Send(new INPUT[] { Key(0x12, false), Key(0x12, true) });
      SetForegroundWindow(last);
      Thread.Sleep(60);
    }
  }

  public static void Combo(ushort[] vks) {
    EnsureTarget();
    var list = new System.Collections.Generic.List<INPUT>();
    foreach (var v in vks) list.Add(Key(v, false));
    for (int k = vks.Length - 1; k >= 0; k--) list.Add(Key(vks[k], true));
    Send(list.ToArray());
  }

  public static void Text(string s) {
    EnsureTarget();
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') Send(new INPUT[] { Key(0x0D, false), Key(0x0D, true) });
      else if (c == '\t') Send(new INPUT[] { Key(0x09, false), Key(0x09, true) });
      else Send(new INPUT[] { Uni(c, false), Uni(c, true) });
      Thread.Sleep(2);
    }
  }
}
"@

[DeckKeys]::Init([uint32]$OwnPid)
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  try {
    if ($line.StartsWith('K ')) {
      $vks = $line.Substring(2).Split(',') | ForEach-Object { [uint16]$_ }
      [DeckKeys]::Combo([uint16[]]$vks)
    } elseif ($line.StartsWith('T ')) {
      $txt = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))
      [DeckKeys]::Text($txt)
    }
    [Console]::Out.WriteLine("OK")
  } catch {
    [Console]::Out.WriteLine("ERR " + $_.Exception.Message)
  }
  [Console]::Out.Flush()
}
