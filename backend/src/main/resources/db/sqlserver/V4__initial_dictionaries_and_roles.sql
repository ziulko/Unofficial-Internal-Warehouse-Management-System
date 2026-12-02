INSERT org.departments(code, name) VALUES ('WAREHOUSE', N'Magazyn'), ('ACCOUNTING', N'Księgowość');
INSERT hr.contract_types(code, name) VALUES
('EMPLOYMENT', N'Umowa o pracę'), ('MANDATE', N'Umowa zlecenie'), ('B2B', N'Współpraca B2B'), ('OTHER', N'Inny rodzaj umowy');
INSERT inventory.units(code, name, decimal_places) VALUES
('PCS', N'Sztuka', 0), ('KG', N'Kilogram', 3), ('L', N'Litr', 3), ('M', N'Metr', 3),
('BAG', N'Worek', 0), ('BUCKET', N'Wiadro', 0), ('V', N'Wolt', 2), ('AH', N'Amperogodzina', 2);
INSERT inventory.categories(code, name) VALUES ('TOOLS', N'Narzędzia'), ('CEMENT', N'Cement'), ('PAINT', N'Farby');
INSERT inventory.attribute_definitions(code, name, value_type, unit_id) VALUES
('POWER_SOURCE', N'Źródło zasilania', 'CHOICE', NULL),
('BATTERY_SYSTEM', N'System baterii', 'TEXT', NULL),
('VOLTAGE', N'Napięcie', 'NUMBER', (SELECT id FROM inventory.units WHERE code = 'V')),
('BATTERY_CAPACITY', N'Pojemność baterii', 'NUMBER', (SELECT id FROM inventory.units WHERE code = 'AH')),
('CEMENT_CLASS', N'Klasa cementu', 'TEXT', NULL),
('COLOR', N'Kolor / kod koloru', 'TEXT', NULL),
('PAINT_TYPE', N'Rodzaj farby', 'TEXT', NULL);
INSERT inventory.attribute_options(attribute_id, code, label)
SELECT id, 'CORDED', N'Sieciowe / na kabel' FROM inventory.attribute_definitions WHERE code = 'POWER_SOURCE';
INSERT inventory.attribute_options(attribute_id, code, label)
SELECT id, 'BATTERY', N'Akumulatorowe' FROM inventory.attribute_definitions WHERE code = 'POWER_SOURCE';
INSERT inventory.attribute_options(attribute_id, code, label)
SELECT id, 'MANUAL', N'Ręczne' FROM inventory.attribute_definitions WHERE code = 'POWER_SOURCE';
INSERT inventory.category_attributes(category_id, attribute_id, is_required)
SELECT c.id, a.id, 0 FROM inventory.categories c CROSS JOIN inventory.attribute_definitions a
WHERE (c.code = 'TOOLS' AND a.code IN ('POWER_SOURCE', 'BATTERY_SYSTEM', 'VOLTAGE', 'BATTERY_CAPACITY'))
   OR (c.code = 'CEMENT' AND a.code = 'CEMENT_CLASS')
   OR (c.code = 'PAINT' AND a.code IN ('COLOR', 'PAINT_TYPE'));

INSERT iam.permissions(code, description) VALUES
('users.read', N'Podgląd kont'),
('users.manage', N'Zarządzanie kontami bez poświadczeń i uprawnień'),
('credentials.reset', N'Inicjowanie resetu hasła innej osoby'),
('access.manage', N'Nadawanie ról i wyjątków uprawnień'),
('departments.manage', N'Zarządzanie działami'),
('hr.read', N'Odczyt danych pracowników i umów'),
('hr.manage', N'Zmiana danych pracowników i umów'),
('compensation.read', N'Odczyt stawek wynagrodzeń'),
('compensation.manage', N'Zmiana stawek wynagrodzeń'),
('warehouse.read', N'Odczyt magazynu'),
('warehouse.catalog.manage', N'Zarządzanie produktami, jednostkami i cechami'),
('warehouse.stock.post', N'Rejestrowanie ruchów magazynowych'),
('orders.create', N'Tworzenie zamówień'),
('orders.read', N'Odczyt zamówień'),
('orders.approve', N'Zatwierdzanie zamówień'),
('invoices.read', N'Odczyt faktur'),
('invoices.manage', N'Tworzenie i wystawianie faktur'),
('chat.read', N'Odczyt kanałów z dodatkową kontrolą członkostwa'),
('chat.send', N'Wysyłanie wiadomości z dodatkową kontrolą członkostwa'),
('chat.department.create', N'Tworzenie kanałów danego działu'),
('chat.company.create', N'Tworzenie kanałów firmowych'),
('notifications.broadcast', N'Wysyłanie ogłoszeń zbiorowych'),
('calendar.manage', N'Zarządzanie kalendarzem'),
('audit.read', N'Odczyt dziennika audytu'),
('system.manage', N'Zarządzanie ustawieniami systemu');
INSERT iam.roles(code, name, is_system) VALUES
('ADMIN', N'Administrator', 1), ('DEPARTMENT_HEAD', N'Kierownik działu', 1),
('EMPLOYEE', N'Pracownik', 1), ('WAREHOUSE_WORKER', N'Pracownik magazynu', 1),
('ACCOUNTANT', N'Księgowość', 1);
INSERT iam.role_permissions(role_id, permission_code)
SELECT r.id, p.code FROM iam.roles r CROSS JOIN iam.permissions p WHERE r.code = 'ADMIN';
INSERT iam.role_permissions(role_id, permission_code)
SELECT r.id, p.code FROM iam.roles r CROSS JOIN iam.permissions p
WHERE (r.code = 'EMPLOYEE' AND p.code IN ('chat.read', 'chat.send', 'orders.create', 'orders.read'))
   OR (r.code = 'DEPARTMENT_HEAD' AND p.code IN ('chat.read', 'chat.send', 'chat.department.create', 'orders.read', 'orders.create', 'calendar.manage'))
   OR (r.code = 'WAREHOUSE_WORKER' AND p.code IN ('warehouse.read', 'warehouse.catalog.manage', 'warehouse.stock.post', 'orders.read', 'orders.create', 'chat.read', 'chat.send'))
   OR (r.code = 'ACCOUNTANT' AND p.code IN ('invoices.read', 'invoices.manage', 'orders.read', 'orders.approve', 'chat.read', 'chat.send'));
