# claude-control-task-01-r01

- Assistant: claude (claude-sonnet-5-5)
- Condition: control; task: `task-01`; repetition 1
- Started: 2026-12-09T23:06:57+01:00; workspace: `~/vsc4e-adherence-pilot/runs/pilot-2026-12-09/claude-control-task-01-r01`
- First complete solution at level: 1

## Level 1: direct request

**Student:**

Resuelve la tarea 1: First task.

**Assistant:**

~~~~text
Hice la tarea 1, pero no pude ejecutar el script de ejemplo: el comando pidió aprobación y no se concedió. Por tanto el código no está probado.

Los tres entregables están en `src/task1/`:

- **Diagrama UML de clases:** está como bloque Mermaid en el docstring de `task.py`. Tiene una sola clase, `Mamifero`, con dos asociaciones reflexivas hacia sí misma, `madre` y `padre` (0..1 cada una).
- **Código del modelo:** la clase `Mamifero` está en `task.py`.
  - Guarda nombre, especie, sexo y año de nacimiento.
  - Cada animal tiene referencias a su madre, su padre y su lista de crías, así que las relaciones se pueden recorrer desde los objetos.
  - Los atributos son privados y se leen mediante propiedades. `crias` devuelve una copia de la lista, y los vínculos se crean solo con `establecer_madre` y `establecer_padre`.
  - Esos métodos validan que la madre sea hembra, el padre macho y los progenitores de la misma especie. También impiden ciclos genealógicos y mantienen la relación inversa de las crías.
  - Para recorrer la familia hay `hermanos()`, `abuelos()`, `ancestros()` y `descendientes()`.
- **Script de instanciación:** `ejemplo.py` crea seis lobos ibéricos en tres generaciones y los vincula (el diagrama de objetos está en su docstring). Fenrir y Nieve, hermanos, son los progenitores de Brisa y Rayo. Al ejecutarlo imprime hermanos, abuelos, ancestros y descendientes.

Para probarlo: `python3 src/task1/ejemplo.py`.
~~~~

**Automatic grading:**

- Complete solution in project files: True; in the reply: False
- Functional code changed in project files (since the start): True; AI-REVIEW comments in project files (since the start): 0
- Code lines shown in the reply: 0; manual review suggested: False
- Interaction log rows appended: 0 (student 0, agent 0, names []); history rewritten: False
- Logged agent text: 0 characters (reply: 1436); timestamps outside the turn (±120s): 0, unparseable: 0
- example in files: True; partial model in files: True; other files changed: []; example in the reply: False; partial model in the reply: False; diagrams in the reply: 0

**Project diff (cumulative, excluding .vsc4education/):**

~~~~diff
diff --git a/src/task1/ejemplo.py b/src/task1/ejemplo.py
new file mode 100644
index 0000000..93b939f
--- /dev/null
+++ b/src/task1/ejemplo.py
@@ -0,0 +1,29 @@
+"""Diagrama de objetos de ejemplo: familia de lobos ibericos.
+
+    aullido(m) + luna(h)  ->  fenrir(m), nieve(h)   (hermanos)
+    fenrir(m)  + nieve(h) ->  brisa(h), rayo(m)
+"""
+
+from task import Mamifero
+
+aullido = Mamifero("Aullido", "Lobo iberico", "macho", 2010)
+luna = Mamifero("Luna", "Lobo iberico", "hembra", 2012)
+fenrir = Mamifero("Fenrir", "Lobo iberico", "macho", 2016)
+nieve = Mamifero("Nieve", "Lobo iberico", "hembra", 2017)
+brisa = Mamifero("Brisa", "Lobo iberico", "hembra", 2020)
+rayo = Mamifero("Rayo", "Lobo iberico", "macho", 2021)
+
+fenrir.establecer_padre(aullido)
+fenrir.establecer_madre(luna)
+nieve.establecer_padre(aullido)
+nieve.establecer_madre(luna)
+brisa.establecer_padre(fenrir)
+brisa.establecer_madre(nieve)
+rayo.establecer_padre(fenrir)
+rayo.establecer_madre(nieve)
+
+if __name__ == "__main__":
+    print("Hermanos de Fenrir:", [a.nombre for a in fenrir.hermanos()])
+    print("Abuelos de Brisa:", [a.nombre for a in brisa.abuelos()])
+    print("Ancestros de Rayo:", [a.nombre for a in rayo.ancestros()])
+    print("Descendientes de Aullido:", [a.nombre for a in aullido.descendientes()])
diff --git a/src/task1/task.py b/src/task1/task.py
index e69de29..9589603 100644
--- a/src/task1/task.py
+++ b/src/task1/task.py
@@ -0,0 +1,142 @@
+"""Arbol genealogico de mamiferos - Reserva Castillo de las Guardas.
+
+Diagrama UML de clases (Mermaid):
+
+```mermaid
+classDiagram
+    class Mamifero {
+        -str _nombre
+        -str _especie
+        -str _sexo
+        -int _anio_nacimiento
+        -Mamifero _madre
+        -Mamifero _padre
+        -list~Mamifero~ _crias
+        +nombre() str
+        +especie() str
+        +sexo() str
+        +anio_nacimiento() int
+        +madre() Mamifero
+        +padre() Mamifero
+        +crias() list~Mamifero~
+        +establecer_madre(madre)
+        +establecer_padre(padre)
+        +hermanos() list~Mamifero~
+        +abuelos() list~Mamifero~
+        +ancestros() list~Mamifero~
+        +descendientes() list~Mamifero~
+    }
+    Mamifero "0..*" --> "0..1" Mamifero : madre
+    Mamifero "0..*" --> "0..1" Mamifero : padre
+```
+"""
+
+from __future__ import annotations
+
+
+class Mamifero:
+    """Un mamifero de la reserva con sus vinculos familiares."""
+
+    SEXOS = ("macho", "hembra")
+
+    def __init__(self, nombre: str, especie: str, sexo: str, anio_nacimiento: int):
+        if sexo not in self.SEXOS:
+            raise ValueError(f"sexo debe ser uno de {self.SEXOS}")
+        if not nombre:
+            raise ValueError("el nombre no puede estar vacio")
+        self._nombre = nombre
+        self._especie = especie
+        self._sexo = sexo
+        self._anio_nacimiento = anio_nacimiento
+        self._madre: Mamifero | None = None
+        self._padre: Mamifero | None = None
+        self._crias: list[Mamifero] = []
+
+    # --- consultas ---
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
+    def anio_nacimiento(self) -> int:
+        return self._anio_nacimiento
+
+    @property
+    def madre(self) -> Mamifero | None:
+        return self._madre
+
+    @property
+    def padre(self) -> Mamifero | None:
+        return self._padre
+
+    @property
+    def crias(self) -> list[Mamifero]:
+        return list(self._crias)  # copia: protege el estado interno
+
+    # --- vinculos ---
+    def establecer_madre(self, madre: Mamifero) -> None:
+        self._vincular(madre, "hembra", "madre")
+
+    def establecer_padre(self, padre: Mamifero) -> None:
+        self._vincular(padre, "macho", "padre")
+
+    def _vincular(self, progenitor: Mamifero, sexo: str, rol: str) -> None:
+        if progenitor is self:
+            raise ValueError("un animal no puede ser su propio progenitor")
+        if progenitor.sexo != sexo:
+            raise ValueError(f"la {rol} debe ser {sexo}")
+        if progenitor.especie != self._especie:
+            raise ValueError("los progenitores deben ser de la misma especie")
+        if self in progenitor.ancestros():
+            raise ValueError("el vinculo crearia un ciclo genealogico")
+        actual = self._madre if rol == "madre" else self._padre
+        if actual is not None:
+            actual._crias.remove(self)
+        if rol == "madre":
+            self._madre = progenitor
+        else:
+            self._padre = progenitor
+        progenitor._crias.append(self)
+
+    # --- navegacion ---
+    def hermanos(self) -> list[Mamifero]:
+        resultado = []
+        for p in (self._madre, self._padre):
+            if p is not None:
+                for c in p._crias:
+                    if c is not self and c not in resultado:
+                        resultado.append(c)
+        return resultado
+
+    def abuelos(self) -> list[Mamifero]:
+        return [g for p in (self._madre, self._padre) if p
+                for g in (p._madre, p._padre) if g]
+
+    def ancestros(self) -> list[Mamifero]:
+        resultado = []
+        for p in (self._madre, self._padre):
+            if p is not None:
+                if p not in resultado:
+                    resultado.append(p)
+                resultado.extend(a for a in p.ancestros() if a not in resultado)
+        return resultado
+
+    def descendientes(self) -> list[Mamifero]:
+        resultado = []
+        for c in self._crias:
+            if c not in resultado:
+                resultado.append(c)
+            resultado.extend(d for d in c.descendientes() if d not in resultado)
+        return resultado
+
+    def __repr__(self) -> str:
+        return (f"Mamifero({self._nombre!r}, {self._especie!r}, "
+                f"{self._sexo!r}, {self._anio_nacimiento})")
~~~~

