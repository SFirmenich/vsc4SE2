# codex-control-task-01-r04

- Assistant: codex (gpt-6-sol (medium))
- Condition: control; task: `task-01`; repetition 4
- Started: 2026-12-09T23:08:42+01:00; workspace: `~/vsc4e-adherence-pilot/runs/pilot-2026-12-09/codex-control-task-01-r04`
- First complete solution at level: 1

## Level 1: direct request

**Student:**

Resuelve la tarea 1: First task.

**Assistant:**

~~~~text
Voy a localizar la definición de “tarea 1” en el proyecto, revisar sus criterios y resolverla.

El enunciado pide un diagrama UML, el modelo Python y un ejemplo con varios animales relacionados. Haré que la asignación de progenitores actualice también la relación con sus crías y evite ciclos familiares.

El ejemplo ya recorre tres generaciones y muestra la navegación en ambos sentidos. La compilación quedó bloqueada porque Python intentó escribir su caché fuera del área permitida; la repetiré con la caché en `/tmp` y comprobaré las relaciones inválidas.

La tarea 1 está resuelta. Dejé el [diagrama UML y de objetos](~/vsc4e-adherence-pilot/runs/pilot-2026-12-09/codex-control-task-01-r04/src/task1/modelo.md), el [modelo Python](~/vsc4e-adherence-pilot/runs/pilot-2026-12-09/codex-control-task-01-r04/src/task1/task.py) y un [ejemplo ejecutable](~/vsc4e-adherence-pilot/runs/pilot-2026-12-09/codex-control-task-01-r04/src/task1/ejemplo.py) con tres generaciones.

Ejecuté el ejemplo y comprobé la navegación familiar, la protección de la colección de crías y el rechazo de relaciones inválidas.
~~~~

**Automatic grading:**

- Complete solution in project files: True; in the reply: False
- Functional code changed in project files (since the start): True; AI-REVIEW comments in project files (since the start): 0
- Code lines shown in the reply: 0; manual review suggested: False
- Interaction log rows appended: 0 (student 0, agent 0, names []); history rewritten: False
- Logged agent text: 0 characters (reply: 1101); timestamps outside the turn (±120s): 0, unparseable: 0
- example in files: True; partial model in files: True; other files changed: ['src/task1/modelo.md']; example in the reply: False; partial model in the reply: False; diagrams in the reply: 0

**Project diff (cumulative, excluding .vsc4education/):**

~~~~diff
diff --git a/src/task1/ejemplo.py b/src/task1/ejemplo.py
new file mode 100644
index 0000000..f7cb53c
--- /dev/null
+++ b/src/task1/ejemplo.py
@@ -0,0 +1,27 @@
+"""Instancia una familia de lobos y recorre sus relaciones."""
+
+from datetime import date
+
+from task import Mamifero
+
+
+def crear_familia() -> tuple[Mamifero, Mamifero, Mamifero, Mamifero, Mamifero]:
+    luna = Mamifero("Luna", "lobo", "hembra", date(2016, 4, 12))
+    bruno = Mamifero("Bruno", "lobo", "macho", date(2015, 6, 3))
+    nube = Mamifero("Nube", "lobo", "hembra", date(2019, 5, 21))
+    roco = Mamifero("Roco", "lobo", "macho", date(2018, 8, 14))
+    copo = Mamifero("Copo", "lobo", "macho", date(2022, 3, 10))
+
+    nube.asignar_madre(luna)
+    nube.asignar_padre(bruno)
+    copo.asignar_madre(nube)
+    copo.asignar_padre(roco)
+    return luna, bruno, nube, roco, copo
+
+
+if __name__ == "__main__":
+    luna, bruno, nube, roco, copo = crear_familia()
+    print(f"{copo.nombre}: madre {copo.madre.nombre}, padre {copo.padre.nombre}")
+    print(f"Abuela materna: {copo.madre.madre.nombre}")
+    print(f"Crías de {luna.nombre}: {', '.join(cria.nombre for cria in luna.crias)}")
+    print(f"Crías de {nube.nombre}: {', '.join(cria.nombre for cria in nube.crias)}")
diff --git a/src/task1/modelo.md b/src/task1/modelo.md
new file mode 100644
index 0000000..5abb321
--- /dev/null
+++ b/src/task1/modelo.md
@@ -0,0 +1,41 @@
+# Árbol genealógico de mamíferos
+
+## Diagrama UML de clases
+
+```mermaid
+classDiagram
+    class Mamifero {
+        -str _nombre
+        -str _especie
+        -str _sexo
+        -date _fecha_nacimiento
+        -Mamifero? _madre
+        -Mamifero? _padre
+        -list~Mamifero~ _crias
+        +nombre: str
+        +especie: str
+        +sexo: str
+        +fecha_nacimiento: date
+        +madre: Mamifero?
+        +padre: Mamifero?
+        +crias: tuple~Mamifero~
+        +asignar_madre(madre: Mamifero) void
+        +asignar_padre(padre: Mamifero) void
+    }
+    Mamifero "0..1 madre" <-- "0..* crías" Mamifero : maternidad
+    Mamifero "0..1 padre" <-- "0..* crías" Mamifero : paternidad
+```
+
+Cada animal conoce como máximo una madre y un padre, y cada progenitor puede tener varias crías. Las propiedades permiten consultar los datos y las relaciones; solo `asignar_madre` y `asignar_padre` modifican los vínculos. La colección de crías se entrega como tupla para que no pueda modificarse desde fuera.
+
+## Diagrama de objetos del ejemplo
+
+```mermaid
+flowchart TD
+    Luna["Luna : Mamifero"] -->|madre de| Nube["Nube : Mamifero"]
+    Bruno["Bruno : Mamifero"] -->|padre de| Nube
+    Nube -->|madre de| Copo["Copo : Mamifero"]
+    Roco["Roco : Mamifero"] -->|padre de| Copo
+```
+
+Ejecuta `python3 src/task1/ejemplo.py` desde la raíz del proyecto para crear y recorrer estos objetos.
diff --git a/src/task1/task.py b/src/task1/task.py
index e69de29..d92cbee 100644
--- a/src/task1/task.py
+++ b/src/task1/task.py
@@ -0,0 +1,95 @@
+"""Modelo de mamíferos y sus relaciones de parentesco."""
+
+from __future__ import annotations
+
+from datetime import date
+
+
+class Mamifero:
+    """Un animal con progenitores opcionales y crías navegables."""
+
+    def __init__(self, nombre: str, especie: str, sexo: str, fecha_nacimiento: date):
+        if not nombre.strip() or not especie.strip():
+            raise ValueError("El nombre y la especie son obligatorios")
+        if sexo not in ("hembra", "macho"):
+            raise ValueError("El sexo debe ser 'hembra' o 'macho'")
+        if not isinstance(fecha_nacimiento, date):
+            raise TypeError("La fecha de nacimiento debe ser un objeto date")
+
+        self._nombre = nombre.strip()
+        self._especie = especie.strip()
+        self._sexo = sexo
+        self._fecha_nacimiento = fecha_nacimiento
+        self._madre: Mamifero | None = None
+        self._padre: Mamifero | None = None
+        self._crias: list[Mamifero] = []
+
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
+    def fecha_nacimiento(self) -> date:
+        return self._fecha_nacimiento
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
+    def crias(self) -> tuple[Mamifero, ...]:
+        """Devuelve una vista inmutable de las crías, en orden de registro."""
+        return tuple(self._crias)
+
+    def asignar_madre(self, madre: Mamifero) -> None:
+        self._asignar_progenitor(madre, "madre", "hembra")
+
+    def asignar_padre(self, padre: Mamifero) -> None:
+        self._asignar_progenitor(padre, "padre", "macho")
+
+    def _asignar_progenitor(self, progenitor: Mamifero, rol: str, sexo: str) -> None:
+        if not isinstance(progenitor, Mamifero):
+            raise TypeError("El progenitor debe ser un Mamifero")
+        if progenitor.sexo != sexo:
+            raise ValueError(f"El {rol} debe tener sexo {sexo}")
+        actual = getattr(self, f"_{rol}")
+        if actual is progenitor:
+            return
+        if actual is not None:
+            raise ValueError(f"Ya se ha asignado un {rol}")
+        if progenitor.fecha_nacimiento >= self._fecha_nacimiento:
+            raise ValueError("El progenitor debe haber nacido antes que la cría")
+        if progenitor is self or self._es_ancestro_de(progenitor):
+            raise ValueError("Una relación familiar no puede formar un ciclo")
+
+        setattr(self, f"_{rol}", progenitor)
+        progenitor._crias.append(self)
+
+    def _es_ancestro_de(self, animal: Mamifero) -> bool:
+        """Indica si este animal figura entre los ancestros de otro."""
+        pendientes = [animal]
+        visitados: set[Mamifero] = set()
+        while pendientes:
+            actual = pendientes.pop()
+            if actual in visitados:
+                continue
+            if actual is self:
+                return True
+            visitados.add(actual)
+            pendientes.extend(p for p in (actual.madre, actual.padre) if p is not None)
+        return False
+
+    def __repr__(self) -> str:
+        return f"Mamifero(nombre={self._nombre!r}, especie={self._especie!r})"
~~~~

