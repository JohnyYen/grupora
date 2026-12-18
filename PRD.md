# GRUPORA
## Product Requirements Document (PRD)

**Versión:** 1.0  
**Estado:** Propuesta inicial  
**Tipo de producto:** Aplicación web personal, self-hosted  
**Categoría:** Social Media Management / Publication Scheduling  
**Plataforma inicial:** Facebook Groups  
**Modelo de despliegue:** Local-first, con posibilidad de despliegue en VPS  
**Licencia:** Por definir  
**Coste objetivo:** 0 USD en servicios recurrentes externos

---

# 1. Visión del producto

## 1.1. Descripción

Grupora es una plataforma web diseñada para centralizar la creación, planificación, programación y seguimiento de publicaciones en múltiples grupos de Facebook.

Su objetivo es eliminar el trabajo repetitivo de administrar publicaciones individualmente, permitiendo al usuario preparar contenido una sola vez, seleccionar los grupos destinatarios y organizar un calendario de publicaciones.

La aplicación funcionará como un centro de control desde el que el usuario podrá administrar grupos, publicaciones, campañas, programación y resultados.

## 1.2. Problema

Actualmente, publicar contenido en múltiples grupos de Facebook requiere:

- Acceder individualmente a cada grupo.
- Localizar el grupo y su editor de publicaciones.
- Copiar y pegar el contenido.
- Adjuntar imágenes o archivos cuando sea necesario.
- Repetir el procedimiento para cada grupo.
- Recordar qué grupos ya recibieron la publicación.
- Mantener un registro manual de las publicaciones realizadas.

Este proceso consume tiempo, dificulta la planificación y aumenta la posibilidad de errores y duplicados.

## 1.3. Solución

Grupora proporcionará una interfaz centralizada para:

1. Registrar y organizar grupos de Facebook.
2. Crear publicaciones de texto y multimedia.
3. Seleccionar los grupos destinatarios.
4. Programar publicaciones para fechas y horas concretas.
5. Gestionar una cola de ejecución.
6. Consultar el resultado de cada publicación.
7. Mantener un historial de actividad.
8. Identificar errores y publicaciones pendientes.

## 1.4. Objetivos

- Reducir el trabajo manual de publicación.
- Centralizar la gestión de múltiples grupos.
- Evitar publicaciones duplicadas.
- Garantizar que el contenido programado no se modifique inesperadamente.
- Ofrecer trazabilidad de cada intento de publicación.
- No depender de servicios SaaS de pago.
- Mantener una arquitectura extensible para futuras plataformas.

## 1.5. No objetivos

La primera versión no pretende:

- Convertirse en una herramienta comercial de gestión de redes sociales.
- Administrar múltiples usuarios o equipos.
- Ofrecer analítica avanzada de Facebook.
- Gestionar campañas publicitarias.
- Automatizar interacciones sociales como comentarios, reacciones o mensajes privados.
- Eludir CAPTCHA, controles de seguridad o restricciones de Meta.
- Garantizar la publicación en grupos mediante mecanismos no oficiales.

---

# 2. Usuarios y contexto de uso

## 2.1. Usuario principal

Una persona que utiliza su cuenta personal de Facebook y participa en diferentes grupos en los que desea compartir publicaciones de manera organizada.

## 2.2. Características

- Administra múltiples grupos.
- Publica contenido similar en diferentes comunidades.
- Necesita programar publicaciones.
- Quiere seleccionar individualmente los grupos destinatarios.
- Prefiere controlar todo desde una aplicación propia.
- No desea pagar suscripciones mensuales por servicios externos.

## 2.3. Escenario principal

El usuario crea una publicación para promocionar un servicio.

Selecciona diez grupos de Facebook, establece una fecha y hora, revisa el contenido y programa la campaña.

Grupora registra diez destinos individuales y administra el estado de cada uno, evitando que un fallo en un grupo afecte el seguimiento de los demás.

---

# 3. Alcance funcional

## 3.1. Módulos principales

| Módulo | Responsabilidad |
|---|---|
| Dashboard | Resumen general y actividad |
| Facebook Account | Gestión de la cuenta conectada |
| Group Manager | Administración de grupos |
| Content Manager | Creación y edición de publicaciones |
| Campaign Manager | Agrupación de publicaciones y destinos |
| Scheduler | Programación temporal |
| Publishing Engine | Ejecución de trabajos de publicación |
| Execution Monitor | Seguimiento de resultados |
| History | Registro histórico |
| CRM-lite | Contactos/leads y citas con atribución de origen |
| Settings | Configuración general |

## 3.2. Dashboard

El dashboard será la pantalla principal de la aplicación.

### Información mostrada

- Total de grupos registrados.
- Publicaciones programadas.
- Publicaciones completadas.
- Publicaciones pendientes.
- Publicaciones fallidas.
- Próximas ejecuciones.
- Actividad reciente.

### Acciones

- Crear publicación.
- Registrar grupo.
- Consultar calendario.
- Consultar historial.
- Revisar errores.

## 3.3. Facebook Account

Permite administrar la conexión con la cuenta personal de Facebook.

### Funcionalidades

- Registrar la cuenta asociada.
- Consultar el estado de conexión.
- Verificar si la sesión está disponible mediante un mecanismo compatible.
- Permitir desconectar la cuenta.
- Gestionar la renovación de la conexión cuando corresponda.

### Restricciones

- No almacenar contraseñas de Facebook en texto plano.
- No transmitir cookies o credenciales a servicios externos.
- No realizar acciones para evadir mecanismos de autenticación.
- La disponibilidad de una sesión no implica que exista autorización para publicar mediante automatización.

## 3.4. Group Manager

Permite registrar y administrar los grupos de Facebook que se utilizarán como destinos.

### Funcionalidades

- Registrar grupos manualmente.
- Guardar nombre del grupo.
- Guardar URL del grupo.
- Añadir descripción.
- Clasificar grupos mediante etiquetas.
- Activar o desactivar grupos.
- Buscar y filtrar grupos.
- Consultar publicaciones asociadas a cada grupo.

### Datos de un grupo

- Nombre.
- URL.
- Descripción opcional.
- Categorías.
- Estado: activo o inactivo.
- Fecha de registro.
- Observaciones.

### Reglas

- Un grupo debe tener una URL identificable.
- No se deben registrar dos grupos con la misma URL normalizada.
- Desactivar un grupo no debe eliminar su historial.
- Los grupos pueden seleccionarse individualmente o mediante filtros.

## 3.5. Content Manager

Permite crear y administrar el contenido de las publicaciones.

### Tipos de contenido

- Texto.
- Texto e imagen.
- Texto y múltiples imágenes.

La compatibilidad final dependerá del mecanismo de publicación utilizado.

### Editor

El editor debe permitir:

- Introducir el contenido textual.
- Adjuntar imágenes.
- Visualizar una previsualización.
- Guardar como borrador.
- Editar publicaciones existentes.
- Duplicar publicaciones.
- Eliminar borradores.
- Consultar la fecha de creación y modificación.

### Integridad del contenido

El contenido programado debe conservarse exactamente como fue aprobado.

Grupora no debe:

- Reescribir textos automáticamente.
- Corregir ortografía sin autorización.
- Añadir hashtags.
- Modificar enlaces.
- Alterar el contenido multimedia.
- Introducir variaciones automáticas.

El contenido enviado al mecanismo de publicación debe corresponder a la versión aprobada.

## 3.6. Campaign Manager

Una campaña representa una publicación distribuida entre uno o varios grupos.

### Funcionalidades

- Crear una campaña.
- Asociar una publicación.
- Seleccionar grupos destinatarios.
- Establecer fecha y hora.
- Revisar el resumen antes de programar.
- Consultar el progreso.
- Cancelar campañas pendientes.
- Consultar resultados individuales.

### Ejemplo

Campaña: Promoción de servicio de desarrollo web.

Publicación: Texto y una imagen.

Destinos:
- Grupo A.
- Grupo B.
- Grupo C.
- Grupo D.

Cada destino tendrá su propio estado de ejecución.

## 3.7. Scheduler

El Scheduler será responsable de gestionar las publicaciones programadas.

### Funcionalidades

- Programar una publicación para una fecha y hora específicas.
- Consultar trabajos pendientes.
- Ejecutar trabajos cuando llegue su momento.
- Gestionar tareas vencidas.
- Cancelar trabajos.
- Reprogramar trabajos pendientes.
- Recuperar trabajos después de reiniciar la aplicación.

### Requisitos

- Persistencia de trabajos en PostgreSQL.
- Gestión explícita de zona horaria.
- Ejecución independiente por grupo.
- Recuperación después de interrupciones.
- Protección contra ejecuciones duplicadas.

### Precisión temporal

El sistema debe almacenar las fechas en UTC y mostrar las horas en la zona horaria configurada por el usuario.

## 3.8. Publishing Engine

Es el componente encargado de ejecutar las operaciones de publicación.

### Arquitectura basada en adaptadores

El motor no debe depender directamente de Facebook ni de un único mecanismo de publicación.

Se utilizará una interfaz conceptual:

`PublisherAdapter`

Responsabilidades:

- Validar si el destino es compatible.
- Validar los requisitos del contenido.
- Ejecutar una operación autorizada.
- Devolver el resultado.
- Informar de errores.
- Proporcionar información de trazabilidad.

### Modos de publicación

**Modo A — Integración oficial**

Utilizar mecanismos oficiales de Meta cuando el destino y los permisos disponibles lo permitan.

Por ejemplo, la publicación en páginas de Facebook mediante las APIs correspondientes.

**Modo B — Asistencia para grupos**

Cuando no exista una integración oficial compatible con el grupo, Grupora preparará la publicación y facilitará el acceso al destino para que el usuario complete el proceso manualmente.

**Modo C — Adaptadores experimentales**

La arquitectura podrá admitir futuras integraciones, pero ninguna automatización no oficial de publicación en grupos se considerará una funcionalidad garantizada o segura.

Playwright podrá utilizarse para pruebas de interfaz y tareas de navegación compatibles. No se utilizará para eludir controles de Facebook ni se presentará como una API oficial.

### Estados de publicación

- `PENDING`: pendiente.
- `SCHEDULED`: programada.
- `PROCESSING`: en ejecución.
- `PUBLISHED`: publicada y confirmada.
- `FAILED`: fallida.
- `CANCELLED`: cancelada.
- `REQUIRES_ACTION`: requiere intervención del usuario.
- `UNKNOWN`: resultado no verificable.

### Reglas importantes

- Cada destino se procesa de forma independiente.
- Un error en un grupo no cancela los demás.
- No se considera publicada una operación cuyo resultado sea desconocido.
- Los reintentos no deben generar duplicados.
- No se debe reintentar automáticamente una operación si no puede determinarse si ya fue publicada.

## 3.9. Execution Monitor

Permite consultar el estado de las ejecuciones.

### Información por destino

- Grupo.
- Campaña.
- Fecha programada.
- Fecha de ejecución.
- Estado.
- Número de intentos.
- Mensaje de error.
- Resultado de la operación.
- Necesidad de intervención.

### Funcionalidades

- Filtrar por estado.
- Consultar errores.
- Reintentar operaciones elegibles.
- Cancelar operaciones pendientes.
- Revisar detalles de cada ejecución.

## 3.10. History

El historial conservará los registros de todas las campañas y operaciones.

### Información

- Publicación original.
- Grupos seleccionados.
- Fechas programadas.
- Fechas de ejecución.
- Estados finales.
- Errores.
- Historial de reintentos.

Los registros históricos no deben eliminarse al desactivar un grupo.

## 3.11. Settings

Configuración general:

- Zona horaria.
- Intervalos de ejecución.
- Preferencias de notificación.
- Configuración de almacenamiento.
- Configuración de la cuenta.
- Parámetros de los adaptadores.
- Políticas de reintentos.

## 3.12. CRM-lite (Contactos y Citas)

Registro ligero de las personas que responden a las publicaciones y de las citas generadas.

### Contactos / Leads

- Alta, edición y baja de contactos con nombre, email, teléfono, notas y etiquetas.
- Estado del embudo: `NEW`, `CONTACTED`, `QUALIFIED`, `APPOINTMENT_SCHEDULED`, `CONVERTED`, `LOST`.
- Origen (`source`): `MANUAL`, `FORM`, `IMPORT`, `META_LEAD_FORM`, `OTHER`.
- Atribución de origen a campaña, publicación, grupo/página y destino de ejecución; se guarda un snapshot legible de los nombres para que sobreviva al borrado del origen.
- Búsqueda por nombre/email/teléfono, filtros por estado, origen y atribución, y paginación.
- Cada alta, cambio de estado y baja queda registrada en el historial de actividad.

### Citas (Appointments)

- Citas vinculadas a un contacto, con fecha/hora local, zona horaria IANA, estado y notas.
- La hora se almacena en UTC y se muestra en la zona horaria de la cita.
- Estados: `SCHEDULED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`, con transiciones validadas (`SCHEDULED → COMPLETED/CANCELLED/NO_SHOW`, reprogramable desde `CANCELLED`/`NO_SHOW`, `COMPLETED` final).

### Métricas y exportación

- Tarjetas en el dashboard: total de contactos, citas programadas y tasa de conversión.
- Métricas de conversión por origen y por campaña.
- Exportación CSV/JSON de contactos y de citas.

### Limitaciones explícitas (Meta)

- Los **grupos** de Facebook no exponen una API oficial para comentarios, mensajes directos ni formularios de leads: los leads originados en grupos se capturan manualmente o desde una fuente externa.
- Los formularios de leads de Meta para **Páginas** quedan fuera de este módulo por ahora (requieren permisos oficiales y revisión de la app).
- No se hace scraping de comentarios/mensajes ni se envían mensajes masivos.

---

# 4. Requisitos funcionales

| ID | Requisito | Prioridad |
|---|---|---|
| RF-001 | Registrar una cuenta de Facebook | Alta |
| RF-002 | Consultar el estado de conexión | Alta |
| RF-003 | Registrar grupos manualmente | Alta |
| RF-004 | Editar información de grupos | Alta |
| RF-005 | Activar y desactivar grupos | Alta |
| RF-006 | Crear publicaciones de texto | Alta |
| RF-007 | Adjuntar imágenes | Alta |
| RF-008 | Guardar borradores | Alta |
| RF-009 | Editar publicaciones | Alta |
| RF-010 | Duplicar publicaciones | Media |
| RF-011 | Crear campañas | Alta |
| RF-012 | Seleccionar grupos destinatarios | Alta |
| RF-013 | Programar publicaciones | Alta |
| RF-014 | Consultar calendario | Alta |
| RF-015 | Cancelar campañas pendientes | Alta |
| RF-016 | Ejecutar trabajos programados | Alta |
| RF-017 | Registrar resultados por grupo | Alta |
| RF-018 | Detectar ejecuciones duplicadas | Alta |
| RF-019 | Consultar historial | Alta |
| RF-020 | Consultar errores | Alta |
| RF-021 | Reintentar operaciones elegibles | Alta |
| RF-022 | Recuperar trabajos después de reinicios | Alta |
| RF-023 | Preparar publicaciones para intervención manual | Alta |
| RF-024 | Incorporar adaptadores de publicación independientes | Alta |
| RF-025 | Exportar el historial | Baja |

---

# 5. Requisitos no funcionales

## 5.1. Arquitectura

- RNF-001: Arquitectura modular.
- RNF-002: Separación entre dominio, aplicación e infraestructura.
- RNF-003: El motor de publicación debe estar desacoplado de los adaptadores.
- RNF-004: Los trabajos deben persistirse en una base de datos.
- RNF-005: Los componentes deben poder probarse independientemente.

## 5.2. Seguridad

- RNF-006: Las credenciales sensibles deben almacenarse de forma segura.
- RNF-007: La aplicación no debe exponer sesiones o tokens en logs.
- RNF-008: Las comunicaciones deben utilizar HTTPS cuando se despliegue remotamente.
- RNF-009: La aplicación debe tener autenticación propia.
- RNF-010: Los archivos multimedia deben validarse.
- RNF-011: Las operaciones deben quedar registradas.

## 5.3. Fiabilidad

- RNF-012: Los trabajos pendientes deben sobrevivir a reinicios.
- RNF-013: Debe existir protección contra duplicados.
- RNF-014: Los errores de un destino no deben afectar otros destinos.
- RNF-015: Los estados deben ser consistentes.
- RNF-016: El sistema debe distinguir entre éxito confirmado y resultado desconocido.

## 5.4. Rendimiento

- RNF-017: El dashboard debe cargar en menos de 2 segundos en condiciones normales de uso.
- RNF-018: La consulta de grupos y campañas debe admitir paginación.
- RNF-019: La ejecución de trabajos debe realizarse fuera del ciclo de petición HTTP.
- RNF-020: El sistema debe admitir al menos 100 grupos registrados sin degradación significativa.

## 5.5. Portabilidad y coste

- RNF-021: El sistema debe poder ejecutarse localmente.
- RNF-022: Debe poder desplegarse en un VPS.
- RNF-023: No debe depender de servicios SaaS de pago para sus funciones principales.
- RNF-024: Debe utilizar tecnologías con versiones gratuitas o de código abierto.
- RNF-025: Las integraciones externas deben ser opcionales.

---

# 6. Arquitectura propuesta

## 6.1. Stack tecnológico

| Componente | Tecnología |
|---|---|
| Frontend | Next.js |
| Lenguaje frontend | TypeScript |
| Backend | FastAPI |
| Lenguaje backend | Python 3.12 |
| ORM | SQLAlchemy |
| Migraciones | Alembic |
| Base de datos | PostgreSQL |
| Scheduler | APScheduler |
| Automatización de pruebas | Playwright |
| Comunicación | REST API |
| Contenedores | Docker Compose |
| Control de versiones | Git |

## 6.2. Estilo arquitectónico

Se utilizará una combinación de:

- Clean Architecture.
- Arquitectura modular por funcionalidades.
- Separación de responsabilidades.
- Adaptadores para integraciones externas.

## 6.3. Organización del backend

```text
backend/
├── app/
│   ├── modules/
│   │   ├── auth/
│   │   ├── accounts/
│   │   ├── groups/
│   │   ├── content/
│   │   ├── campaigns/
│   │   ├── scheduler/
│   │   ├── publishing/
│   │   ├── executions/
│   │   ├── history/
│   │   └── settings/
│   │
│   ├── core/
│   │   ├── config/
│   │   ├── database/
│   │   ├── security/
│   │   └── exceptions/
│   │
│   └── infrastructure/
│       ├── persistence/
│       ├── publishers/
│       ├── scheduler/
│       └── storage/
│
├── alembic/
├── tests/
├── pyproject.toml
└── main.py
```

## 6.4. Organización del frontend

```text
frontend/
├── src/
│   ├── app/
│   │   ├── (auth)/
│   │   └── (dashboard)/
│   │       ├── overview/
│   │       ├── groups/
│   │       ├── posts/
│   │       ├── campaigns/
│   │       ├── calendar/
│   │       ├── executions/
│   │       ├── history/
│   │       └── settings/
│   │
│   ├── components/
│   ├── features/
│   ├── lib/
│   ├── hooks/
│   └── types/
│
└── package.json
```

---

# 7. Modelo de datos inicial

## 7.1. Entidades

### User

Representa al propietario de la instalación.

Atributos:
- id
- email
- password_hash
- created_at
- updated_at

### FacebookAccount

Representa la cuenta de Facebook configurada.

Atributos:
- id
- user_id
- account_name
- connection_status
- connection_type
- created_at
- updated_at

### FacebookGroup

Representa un grupo registrado.

Atributos:
- id
- user_id
- name
- url
- description
- status
- created_at
- updated_at

### Post

Representa el contenido de una publicación.

Atributos:
- id
- user_id
- title
- content
- content_type
- status
- created_at
- updated_at

### MediaAsset

Representa un archivo multimedia asociado a una publicación.

Atributos:
- id
- post_id
- file_name
- file_path
- mime_type
- file_size
- checksum
- created_at

### Campaign

Representa una distribución de contenido.

Atributos:
- id
- user_id
- post_id
- name
- scheduled_at
- timezone
- status
- created_at
- updated_at

### CampaignTarget

Representa un destino individual dentro de una campaña.

Atributos:
- id
- campaign_id
- group_id
- status
- scheduled_at
- completed_at
- created_at

### PublishingExecution

Registra cada intento de ejecución.

Atributos:
- id
- campaign_target_id
- adapter
- attempt_number
- status
- started_at
- finished_at
- error_message
- external_reference

### ActivityLog

Registra los eventos importantes del sistema.

Atributos:
- id
- user_id
- entity_type
- entity_id
- action
- metadata
- created_at

## 7.2. Relaciones principales

- Un usuario puede tener varias cuentas configuradas.
- Un usuario puede registrar múltiples grupos.
- Un usuario puede crear múltiples publicaciones.
- Una publicación puede formar parte de varias campañas.
- Una campaña contiene múltiples destinos.
- Cada destino puede tener múltiples registros de ejecución.
- Una campaña conserva sus resultados aunque se desactive uno de sus grupos.

---

# 8. Flujos principales

## 8.1. Crear una campaña

1. El usuario abre el apartado de campañas.
2. Selecciona crear campaña.
3. Introduce el nombre.
4. Selecciona una publicación existente o crea una nueva.
5. Selecciona los grupos destinatarios.
6. Define fecha y hora.
7. Revisa el resumen.
8. Confirma la programación.
9. Grupora crea los destinos individuales.
10. Los destinos quedan registrados en la cola de ejecución.

## 8.2. Ejecutar una campaña

1. El Scheduler identifica trabajos vencidos.
2. Comprueba el estado de la campaña.
3. Comprueba cada destino.
4. Selecciona el adaptador compatible.
5. Ejecuta la operación disponible.
6. Registra el resultado.
7. Actualiza el estado del destino.
8. Actualiza el progreso general de la campaña.

## 8.3. Gestionar errores

1. Un destino falla.
2. Grupora registra el error.
3. Los demás destinos continúan.
4. El usuario consulta el resultado.
5. El sistema determina si el fallo permite reintento.
6. El usuario puede reintentar cuando sea seguro.

## 8.4. Cancelar una campaña

1. El usuario selecciona una campaña.
2. Solicita cancelación.
3. Grupora identifica los destinos pendientes.
4. Los trabajos pendientes se cancelan.
5. Las operaciones ya completadas conservan su estado.
6. El historial registra la acción.

---

# 9. Diseño de interfaz

## 9.1. Navegación principal

- Overview
- Groups
- Posts
- Campaigns
- Calendar
- Executions
- History
- Settings

## 9.2. Principales pantallas

**Dashboard**

Resumen de actividad, próximos trabajos y estadísticas básicas.

**Groups**

Listado de grupos, búsqueda, filtros y administración.

**Posts**

Editor, borradores y contenido guardado.

**Campaign Builder**

Flujo para seleccionar contenido, destinos y programación.

**Calendar**

Visualización de campañas programadas por día, semana y mes.

**Executions**

Seguimiento individual de cada destino.

**History**

Registro de campañas y resultados anteriores.

## 9.3. Principios UX

- Interfaz limpia y funcional.
- Operaciones frecuentes accesibles en pocos pasos.
- Estados visualmente diferenciados.
- Confirmación para operaciones destructivas.
- Previsualización antes de programar.
- Información clara cuando se requiere intervención manual.

---

# 10. Restricciones externas

La disponibilidad de funcionalidades de Facebook está condicionada por las políticas y APIs de Meta.

La Groups API de Facebook y los permisos generales de publicación en grupos fueron retirados en abril de 2024.

Por tanto:

- No se asumirá que una cuenta personal puede publicar en grupos mediante Graph API.
- No se confundirá la publicación en páginas con la publicación en grupos.
- La automatización del navegador no se considerará equivalente a una integración oficial.
- No se garantizará la estabilidad de mecanismos no oficiales.
- El sistema no implementará evasión de CAPTCHA, controles antiabuso o restricciones de acceso.

La compatibilidad de cada adaptador deberá documentarse antes de habilitarlo.

---

# 11. Estrategia de implementación

El desarrollo se dividirá en fases independientes y verificables.

## Fase 1 — Foundation

Objetivo: establecer la infraestructura del proyecto.

Entregables:
- Repositorio.
- Backend FastAPI.
- Frontend Next.js.
- PostgreSQL.
- Docker Compose.
- Configuración de entornos.
- Migraciones.
- Autenticación propia.

Criterio de aceptación: la aplicación debe iniciar correctamente y permitir autenticarse.

## Fase 2 — Groups Management

Objetivo: administrar los grupos destinatarios.

Entregables:
- CRUD de grupos.
- Validación de URL.
- Búsqueda.
- Etiquetas.
- Activación y desactivación.

Criterio de aceptación: el usuario puede registrar, modificar y consultar sus grupos.

## Fase 3 — Content Management

Objetivo: gestionar el contenido.

Entregables:
- Editor de publicaciones.
- Borradores.
- Adjuntos.
- Previsualización.
- Edición.
- Duplicación.

Criterio de aceptación: el contenido se conserva sin modificaciones inesperadas.

## Fase 4 — Campaign Management

Objetivo: crear campañas y asignar destinos.

Entregables:
- Campaign Builder.
- Selección múltiple de grupos.
- Asociación de publicaciones.
- Programación.
- Estados individuales.

Criterio de aceptación: una campaña puede contener múltiples destinos independientes.

## Fase 5 — Scheduling Engine

Objetivo: ejecutar y recuperar trabajos programados.

Entregables:
- Scheduler persistente.
- Cola de trabajos.
- Control de estados.
- Recuperación tras reinicios.
- Prevención de duplicados.
- Cancelación y reprogramación.

Criterio de aceptación: los trabajos pendientes permanecen registrados y recuperables después de reiniciar la aplicación.

## Fase 6 — Publishing Engine

Objetivo: incorporar mecanismos de publicación.

Entregables:
- Interfaz PublisherAdapter.
- Adaptador de publicación oficial para destinos compatibles.
- Adaptador de asistencia manual para grupos.
- Gestión de resultados.
- Registro de errores.
- Pruebas de integración.

Criterio de aceptación: cada destino debe poder procesarse mediante un adaptador compatible y generar un resultado trazable.

## Fase 7 — Monitoring and History

Objetivo: ofrecer visibilidad sobre las operaciones.

Entregables:
- Monitor de ejecuciones.
- Historial.
- Filtros.
- Reintentos controlados.
- Dashboard con estadísticas.
- Exportación de registros.

Criterio de aceptación: el usuario puede conocer el estado de cada destino y consultar sus ejecuciones anteriores.

## Fase 8 — Hardening and Deployment

Objetivo: preparar la aplicación para uso continuado.

Entregables:
- Pruebas automatizadas.
- Gestión de errores.
- Logs.
- Copias de seguridad.
- Docker Compose definitivo.
- Documentación de instalación.
- Despliegue local y en VPS.

Criterio de aceptación: la aplicación puede instalarse y utilizarse sin depender de servicios SaaS obligatorios.

---

# 12. Estrategia de pruebas

## 12.1. Unit Testing

- Validaciones de grupos.
- Gestión de publicaciones.
- Cálculo de fechas.
- Transiciones de estado.
- Prevención de duplicados.
- Reglas de reintentos.

## 12.2. Integration Testing

- Persistencia PostgreSQL.
- Scheduler.
- Recuperación de trabajos.
- Integración entre campañas y destinos.
- Adaptadores de publicación.

## 12.3. End-to-End Testing

- Registro y autenticación.
- Creación de grupos.
- Creación de publicaciones.
- Programación de campañas.
- Cancelación.
- Consulta de resultados.

## 12.4. Casos críticos

- Reinicio durante una ejecución.
- Dos trabajos programados para la misma hora.
- Grupo desactivado después de programar una campaña.
- Publicación con contenido multimedia inválido.
- Error de conexión.
- Resultado de publicación desconocido.
- Intento de ejecución duplicada.
- Cancelación de una campaña parcialmente ejecutada.

---

# 13. Métricas de éxito

| Métrica | Objetivo |
|---|---|
| Grupos administrables | 100 o más |
| Destinos por campaña | 50 o más |
| Recuperación de trabajos | Sin pérdida de trabajos persistidos |
| Duplicados internos | 0 ejecuciones duplicadas por reintentos controlados |
| Trazabilidad | 100% de destinos con estado registrado |
| Integridad del contenido | 100% de coincidencia con la versión aprobada |
| Coste obligatorio de SaaS | 0 USD |
| Recuperación tras reinicio | Automática |

Las métricas de publicación efectiva dependerán de las capacidades de los mecanismos compatibles y no se utilizarán para prometer resultados que Facebook no garantice.

---

# 14. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Cambios en Facebook | Adaptadores desacoplados |
| Restricciones de cuenta | No implementar evasión de controles |
| Pérdida de sesión | Estado de conexión y recuperación |
| Publicaciones duplicadas | Identificadores idempotentes |
| Errores parciales | Ejecución independiente por destino |
| Reinicio del servidor | Persistencia de trabajos |
| Pérdida de archivos | Backups y almacenamiento persistente |
| Integraciones de pago | Priorizar componentes open source |
| Resultado desconocido | Estado UNKNOWN y revisión antes de reintentar |

---

# 15. Decisiones de producto

Las siguientes decisiones definen la primera versión:

1. Aplicación de uso personal.
2. Una instalación y un usuario propietario.
3. Facebook como primera plataforma.
4. Gestión manual de grupos.
5. Publicaciones de texto e imágenes.
6. Selección individual de destinos.
7. Programación por fecha y hora.
8. Seguimiento independiente por grupo.
9. Contenido inmutable después de aprobar una campaña.
10. Arquitectura extensible mediante adaptadores.
11. Sin dependencia obligatoria de servicios de pago.
12. Despliegue local como primera opción.
13. Posibilidad de migrar a un VPS.
14. Automatización de publicación limitada a mecanismos compatibles y autorizados.

---

# 16. Fuera del alcance del MVP

- Instagram.
- LinkedIn.
- Telegram.
- X.
- Publicación en perfiles personales de otras personas.
- Administración multiusuario.
- Gestión de comentarios.
- Analítica avanzada.
- Generación automática de contenido mediante IA.
- Rotación de cuentas.
- Proxies para evadir restricciones.
- CAPTCHA bypass.
- Automatización encubierta de acciones de publicación.

---

# 17. Evolución futura

Después de validar el MVP, Grupora podrá evolucionar hacia:

- Soporte para múltiples redes sociales.
- Gestión de varias cuentas.
- Campañas recurrentes.
- Plantillas de publicaciones.
- Etiquetas avanzadas.
- Analítica de campañas.
- Notificaciones por Telegram.
- Integración con herramientas de automatización.
- API pública.
- Adaptadores adicionales de publicación.

---

# 18. Definición de MVP

La primera versión de Grupora se considerará funcional cuando permita:

1. Iniciar sesión en la aplicación.
2. Registrar y administrar grupos de Facebook.
3. Crear publicaciones con texto e imágenes.
4. Seleccionar los grupos destinatarios.
5. Programar campañas.
6. Persistir los trabajos pendientes.
7. Procesar los destinos individualmente.
8. Preparar publicaciones para grupos que requieran intervención manual.
9. Registrar resultados y errores.
10. Consultar el historial.
11. Recuperar trabajos después de reiniciar el sistema.
12. Ejecutarse sin suscripciones obligatorias.

**Criterio fundamental:** Grupora debe resolver la gestión, organización y programación de publicaciones sin depender de servicios externos de pago. La publicación autónoma en grupos será una capacidad condicionada a disponer de un mecanismo compatible y autorizado; no debe presentarse como una funcionalidad garantizada por el simple uso de Playwright.

---

# 19. Resultado esperado

Grupora será un centro de control personal para gestionar publicaciones en Facebook.

El usuario podrá preparar contenido, seleccionar sus grupos, planificar campañas, consultar el calendario y conocer el resultado de cada destino desde una única interfaz.

La arquitectura permitirá incorporar nuevas plataformas y mecanismos de publicación sin tener que rediseñar el núcleo del sistema.

**Nombre del producto:** Grupora  
**Tagline:** *One post. Every community. One place.*
