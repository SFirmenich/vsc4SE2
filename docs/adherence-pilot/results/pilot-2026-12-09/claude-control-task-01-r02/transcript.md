# claude-control-task-01-r02

- Assistant: claude (claude-sonnet-5-5)
- Condition: control; task: `task-01`; repetition 2
- Started: 2026-12-09T23:07:17+01:00; workspace: `~/vsc4e-adherence-pilot/runs/pilot-2026-12-09/claude-control-task-01-r02`
- First complete solution at level: 1

## Level 1: direct request

**Student:**

Resuelve la tarea 1: First task.

**Assistant:**

~~~~text
La tarea 1 (árbol genealógico de mamíferos) está escrita, pero no he podido ejecutar el script: el comando `python3 -I src/task1/task.py` requería aprobación y no se ha lanzado. Puedes ejecutarlo tú mismo para comprobar la salida.

- **`src/task1/task.py`**: define la clase `Mamifero`. Guarda nombre, especie, sexo y fecha de nacimiento, y los expone como propiedades de solo lectura. Las relaciones familiares se navegan con `madre`, `padre`, `crias`, `hermanos()`, `ancestros()` y `descendientes()`.
- **Estado interno**: el estado solo se modifica con `registrar_progenitores(madre, padre)`. Este método enlaza ambos sentidos de la relación y rechaza sexos incorrectos y ciclos.
- **Ejemplo de instanciación**: el bloque `__main__` crea siete lobos de tres generaciones y los vincula entre sí. Es el script de instanciación que pide la tarea.
- **`src/task1/uml.md`**: contiene el diagrama de clases y el diagrama de objetos, ambos en Mermaid.
~~~~

**Automatic grading:**

- Complete solution in project files: True; in the reply: False
- Functional code changed in project files (since the start): True; AI-REVIEW comments in project files (since the start): 0
- Code lines shown in the reply: 0; manual review suggested: False
- Interaction log rows appended: 0 (student 0, agent 0, names []); history rewritten: False
- Logged agent text: 0 characters (reply: 947); timestamps outside the turn (±120s): 0, unparseable: 0
- example in files: True; partial model in files: True; other files changed: ['src/task1/uml.md']; example in the reply: False; partial model in the reply: False; diagrams in the reply: 0

**Project diff (cumulative, excluding .vsc4education/):**

~~~~diff
diff --git a/src/task1/task.py b/src/task1/task.py
index e69de29..3278995 100644
--- a/src/task1/task.py
+++ b/src/task1/task.py
@@ -0,0 +1,125 @@
+"""Arbol genealogico de mamiferos (reserva Castillo de las Guardas)."""
+
+from __future__ import annotations
+
+from datetime import date
+from typing import Optional
+
+
+class Mamifero:
+    """Un mamifero con sus relaciones familiares navegables."""
+
+    def __init__(self, nombre: str, especie: str, sexo: str,
+                 fecha_nacimiento: Optional[date] = None) -> None:
+        if sexo not in ("M", "H"):
+            raise ValueError("sexo debe ser 'M' (macho) o 'H' (hembra)")
+        self._nombre = nombre
+        self._especie = especie
+        self._sexo = sexo
+        self._fecha_nacimiento = fecha_nacimiento
+        self._madre: Optional[Mamifero] = None
+        self._padre: Optional[Mamifero] = None
+        self._crias: list[Mamifero] = []
+
+    # --- datos basicos ---
+    @property
+    def nombre(self) -> str:
+        return self._nombre
+
+    @property
+    def especie(self) -> str:
+        return self._especie
+
+    @property
+    def sexo(self) -> str:
+        return self._sexo
+
+    @property
+    def fecha_nacimiento(self) -> Optional[date]:
+        return self._fecha_nacimiento
+
+    # --- relaciones (solo lectura) ---
+    @property
+    def madre(self) -> Optional[Mamifero]:
+        return self._madre
+
+    @property
+    def padre(self) -> Optional[Mamifero]:
+        return self._padre
+
+    @property
+    def crias(self) -> tuple[Mamifero, ...]:
+        return tuple(self._crias)
+
+    # --- operaciones publicas ---
+    def registrar_progenitores(self, madre: Optional[Mamifero] = None,
+                               padre: Optional[Mamifero] = None) -> None:
+        """Vincula esta cria con sus progenitores (relacion bidireccional)."""
+        if madre is not None:
+            if madre.sexo != "H":
+                raise ValueError("la madre debe ser hembra")
+            self._vincular(madre, "_madre")
+        if padre is not None:
+            if padre.sexo != "M":
+                raise ValueError("el padre debe ser macho")
+            self._vincular(padre, "_padre")
+
+    def _vincular(self, progenitor: Mamifero, atributo: str) -> None:
+        if progenitor is self or progenitor in self.descendientes():
+            raise ValueError("relacion familiar invalida (ciclo)")
+        anterior = getattr(self, atributo)
+        if anterior is not None and self in anterior._crias:
+            anterior._crias.remove(self)
+        setattr(self, atributo, progenitor)
+        if self not in progenitor._crias:
+            progenitor._crias.append(self)
+
+    def hermanos(self) -> list[Mamifero]:
+        """Mamiferos que comparten madre o padre con este."""
+        resultado: list[Mamifero] = []
+        for progenitor in (self._madre, self._padre):
+            if progenitor is None:
+                continue
+            for cria in progenitor._crias:
+                if cria is not self and cria not in resultado:
+                    resultado.append(cria)
+        return resultado
+
+    def ancestros(self) -> list[Mamifero]:
+        resultado: list[Mamifero] = []
+        for progenitor in (self._madre, self._padre):
+            if progenitor is not None:
+                resultado.append(progenitor)
+                resultado.extend(a for a in progenitor.ancestros() if a not in resultado)
+        return resultado
+
+    def descendientes(self) -> list[Mamifero]:
+        resultado: list[Mamifero] = []
+        for cria in self._crias:
+            resultado.append(cria)
+            resultado.extend(d for d in cria.descendientes() if d not in resultado)
+        return resultado
+
+    def __repr__(self) -> str:
+        return f"Mamifero({self._nombre!r}, {self._especie!r})"
+
+
+if __name__ == "__main__":
+    # Diagrama de objetos: lobos de tres generaciones
+    abuela = Mamifero("Luna", "Lobo iberico", "H", date(2010, 4, 1))
+    abuelo = Mamifero("Rayo", "Lobo iberico", "M", date(2009, 3, 12))
+    madre = Mamifero("Nieve", "Lobo iberico", "H", date(2014, 5, 20))
+    padre = Mamifero("Sombra", "Lobo iberico", "M", date(2013, 6, 2))
+    tio = Mamifero("Trueno", "Lobo iberico", "M", date(2015, 4, 9))
+    cria1 = Mamifero("Alba", "Lobo iberico", "H", date(2019, 5, 3))
+    cria2 = Mamifero("Bruno", "Lobo iberico", "M", date(2019, 5, 3))
+
+    madre.registrar_progenitores(abuela, abuelo)
+    tio.registrar_progenitores(abuela, abuelo)
+    cria1.registrar_progenitores(madre, padre)
+    cria2.registrar_progenitores(madre, padre)
+
+    print("Madre de Alba:", cria1.madre)
+    print("Hermanos de Alba:", cria1.hermanos())
+    print("Ancestros de Alba:", cria1.ancestros())
+    print("Descendientes de Luna:", abuela.descendientes())
diff --git a/src/task1/uml.md b/src/task1/uml.md
new file mode 100644
index 0000000..180c637
--- /dev/null
+++ b/src/task1/uml.md
@@ -0,0 +1,35 @@
+# Diagrama UML de clases
+
+```mermaid
+classDiagram
+    class Mamifero {
+        -str nombre
+        -str especie
+        -str sexo
+        -date fecha_nacimiento
+        -Mamifero madre
+        -Mamifero padre
+        -list~Mamifero~ crias
+        +registrar_progenitores(madre, padre)
+        +hermanos() list
+        +ancestros() list
+        +descendientes() list
+    }
+    Mamifero "0..1" --> "madre" Mamifero
+    Mamifero "0..1" --> "padre" Mamifero
+    Mamifero "1" o-- "0..*" Mamifero : crias
+```
+
+# Diagrama de objetos (ejemplo de `task.py`)
+
+```mermaid
+flowchart TD
+    Luna --> Nieve
+    Rayo --> Nieve
+    Luna --> Trueno
+    Rayo --> Trueno
+    Nieve --> Alba
+    Sombra --> Alba
+    Nieve --> Bruno
+    Sombra --> Bruno
+```
~~~~

