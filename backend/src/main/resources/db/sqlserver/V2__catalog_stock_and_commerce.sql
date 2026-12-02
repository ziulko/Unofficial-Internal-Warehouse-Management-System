CREATE TABLE inventory.units (
    id BIGINT IDENTITY PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    name NVARCHAR(80) NOT NULL,
    decimal_places TINYINT NOT NULL DEFAULT 3 CHECK (decimal_places <= 6),
    is_active BIT NOT NULL DEFAULT 1
);
CREATE TABLE inventory.categories (
    id BIGINT IDENTITY PRIMARY KEY,
    code VARCHAR(60) NOT NULL UNIQUE,
    name NVARCHAR(120) NOT NULL,
    parent_id BIGINT NULL REFERENCES inventory.categories(id),
    is_active BIT NOT NULL DEFAULT 1,
    CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE TABLE inventory.products (
    id BIGINT IDENTITY PRIMARY KEY,
    sku VARCHAR(80) NOT NULL UNIQUE,
    name NVARCHAR(250) NOT NULL,
    category_id BIGINT NOT NULL REFERENCES inventory.categories(id),
    base_unit_id BIGINT NOT NULL REFERENCES inventory.units(id),
    tracking_mode VARCHAR(10) NOT NULL CHECK (tracking_mode IN ('BULK', 'SERIAL')),
    description NVARCHAR(MAX) NULL,
    is_active BIT NOT NULL DEFAULT 1,
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION
);
CREATE INDEX ix_product_category ON inventory.products(category_id);
-- Product-specific conversion: a bag of this cement can represent 25 kg.
CREATE TABLE inventory.product_units (
    product_id BIGINT NOT NULL REFERENCES inventory.products(id),
    unit_id BIGINT NOT NULL REFERENCES inventory.units(id),
    base_quantity DECIMAL(19,6) NOT NULL CHECK (base_quantity > 0),
    PRIMARY KEY (product_id, unit_id)
);
CREATE TABLE inventory.attribute_definitions (
    id BIGINT IDENTITY PRIMARY KEY,
    code VARCHAR(60) NOT NULL UNIQUE,
    name NVARCHAR(120) NOT NULL,
    value_type VARCHAR(10) NOT NULL CHECK (value_type IN ('TEXT', 'NUMBER', 'BOOLEAN', 'CHOICE')),
    unit_id BIGINT NULL REFERENCES inventory.units(id),
    is_active BIT NOT NULL DEFAULT 1,
    UNIQUE (id, value_type)
);
CREATE TABLE inventory.attribute_options (
    id BIGINT IDENTITY PRIMARY KEY,
    attribute_id BIGINT NOT NULL REFERENCES inventory.attribute_definitions(id),
    code VARCHAR(60) NOT NULL,
    label NVARCHAR(160) NOT NULL,
    UNIQUE (attribute_id, code),
    UNIQUE (attribute_id, id)
);
CREATE TABLE inventory.category_attributes (
    category_id BIGINT NOT NULL REFERENCES inventory.categories(id),
    attribute_id BIGINT NOT NULL REFERENCES inventory.attribute_definitions(id),
    is_required BIT NOT NULL DEFAULT 0,
    PRIMARY KEY (category_id, attribute_id)
);
CREATE TABLE inventory.product_attributes (
    product_id BIGINT NOT NULL REFERENCES inventory.products(id),
    attribute_id BIGINT NOT NULL,
    value_type VARCHAR(10) NOT NULL,
    text_value NVARCHAR(1000) NULL,
    number_value DECIMAL(19,6) NULL,
    boolean_value BIT NULL,
    option_id BIGINT NULL,
    PRIMARY KEY (product_id, attribute_id),
    FOREIGN KEY (attribute_id, value_type) REFERENCES inventory.attribute_definitions(id, value_type),
    FOREIGN KEY (attribute_id, option_id) REFERENCES inventory.attribute_options(attribute_id, id),
    CHECK (
      (value_type = 'TEXT' AND text_value IS NOT NULL AND number_value IS NULL AND boolean_value IS NULL AND option_id IS NULL) OR
      (value_type = 'NUMBER' AND text_value IS NULL AND number_value IS NOT NULL AND boolean_value IS NULL AND option_id IS NULL) OR
      (value_type = 'BOOLEAN' AND text_value IS NULL AND number_value IS NULL AND boolean_value IS NOT NULL AND option_id IS NULL) OR
      (value_type = 'CHOICE' AND text_value IS NULL AND number_value IS NULL AND boolean_value IS NULL AND option_id IS NOT NULL)
    )
);
CREATE TABLE inventory.warehouses (
    id BIGINT IDENTITY PRIMARY KEY,
    department_id BIGINT NOT NULL REFERENCES org.departments(id),
    code VARCHAR(40) NOT NULL UNIQUE,
    name NVARCHAR(160) NOT NULL,
    is_active BIT NOT NULL DEFAULT 1
);
CREATE TABLE inventory.locations (
    id BIGINT IDENTITY PRIMARY KEY,
    warehouse_id BIGINT NOT NULL REFERENCES inventory.warehouses(id),
    code VARCHAR(60) NOT NULL,
    name NVARCHAR(160) NOT NULL,
    is_active BIT NOT NULL DEFAULT 1,
    UNIQUE (warehouse_id, code)
);
CREATE TABLE inventory.assets (
    id BIGINT IDENTITY PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES inventory.products(id),
    asset_tag VARCHAR(80) NOT NULL UNIQUE,
    serial_number NVARCHAR(160) NULL,
    acquired_on DATE NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'ISSUED', 'SERVICE', 'RETIRED')),
    version ROWVERSION
);
CREATE TABLE inventory.asset_assignments (
    id BIGINT IDENTITY PRIMARY KEY,
    asset_id BIGINT NOT NULL REFERENCES inventory.assets(id),
    employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
    issued_by BIGINT NOT NULL REFERENCES iam.users(id),
    issued_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    returned_at DATETIME2(3) NULL,
    CHECK (returned_at IS NULL OR returned_at >= issued_at)
);
CREATE UNIQUE INDEX ux_asset_active_assignment ON inventory.asset_assignments(asset_id) WHERE returned_at IS NULL;
CREATE TABLE inventory.stock_balances (
    product_id BIGINT NOT NULL REFERENCES inventory.products(id),
    location_id BIGINT NOT NULL REFERENCES inventory.locations(id),
    quantity DECIMAL(19,6) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    version ROWVERSION,
    PRIMARY KEY (product_id, location_id)
);
CREATE TABLE inventory.stock_movements (
    id BIGINT IDENTITY PRIMARY KEY,
    request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
    product_id BIGINT NOT NULL REFERENCES inventory.products(id),
    location_id BIGINT NOT NULL REFERENCES inventory.locations(id),
    quantity_delta DECIMAL(19,6) NOT NULL CHECK (quantity_delta <> 0),
    movement_type VARCHAR(20) NOT NULL CHECK (movement_type IN ('RECEIPT', 'ISSUE', 'ADJUSTMENT')),
    reference NVARCHAR(120) NOT NULL,
    performed_by BIGINT NOT NULL REFERENCES iam.users(id),
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    CHECK ((movement_type = 'RECEIPT' AND quantity_delta > 0) OR
           (movement_type = 'ISSUE' AND quantity_delta < 0) OR movement_type = 'ADJUSTMENT')
);
CREATE INDEX ix_stock_history ON inventory.stock_movements(product_id, location_id, created_at, id);

CREATE TABLE purchasing.partners (
    id BIGINT IDENTITY PRIMARY KEY,
    name NVARCHAR(250) NOT NULL,
    tax_number NVARCHAR(40) NULL,
    address NVARCHAR(500) NULL,
    email NVARCHAR(254) NULL,
    is_active BIT NOT NULL DEFAULT 1
);
CREATE TABLE purchasing.orders (
    id BIGINT IDENTITY PRIMARY KEY,
    order_number VARCHAR(80) NOT NULL UNIQUE,
    department_id BIGINT NOT NULL REFERENCES org.departments(id),
    supplier_id BIGINT NULL REFERENCES purchasing.partners(id),
    requested_by BIGINT NOT NULL REFERENCES iam.users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED', 'CANCELLED')),
    currency CHAR(3) NOT NULL DEFAULT 'PLN',
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION
);
CREATE INDEX ix_orders_department ON purchasing.orders(department_id, status, created_at);
CREATE TABLE purchasing.order_lines (
    id BIGINT IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES purchasing.orders(id),
    line_number INT NOT NULL CHECK (line_number > 0),
    product_id BIGINT NULL REFERENCES inventory.products(id),
    description NVARCHAR(500) NOT NULL,
    unit_id BIGINT NOT NULL REFERENCES inventory.units(id),
    quantity DECIMAL(19,6) NOT NULL CHECK (quantity > 0),
    estimated_unit_price DECIMAL(19,4) NULL CHECK (estimated_unit_price >= 0),
    UNIQUE (order_id, line_number)
);
CREATE TABLE purchasing.order_decisions (
    id BIGINT IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES purchasing.orders(id),
    decided_by BIGINT NOT NULL REFERENCES iam.users(id),
    decision VARCHAR(10) NOT NULL CHECK (decision IN ('APPROVE', 'REJECT')),
    comment NVARCHAR(1000) NULL,
    decided_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX ix_order_decisions ON purchasing.order_decisions(order_id, decided_at);

-- Snapshot fields preserve issued documents when partner/product data changes.
CREATE TABLE billing.invoices (
    id BIGINT IDENTITY PRIMARY KEY,
    invoice_number NVARCHAR(100) NOT NULL,
    direction VARCHAR(10) NOT NULL CHECK (direction IN ('PURCHASE', 'SALE')),
    partner_id BIGINT NOT NULL REFERENCES purchasing.partners(id),
    order_id BIGINT NULL REFERENCES purchasing.orders(id),
    seller_name NVARCHAR(250) NOT NULL,
    seller_tax_number NVARCHAR(40) NULL,
    seller_address NVARCHAR(500) NOT NULL,
    buyer_name NVARCHAR(250) NOT NULL,
    buyer_tax_number NVARCHAR(40) NULL,
    buyer_address NVARCHAR(500) NOT NULL,
    issued_on DATE NOT NULL,
    due_on DATE NULL,
    currency CHAR(3) NOT NULL DEFAULT 'PLN',
    status VARCHAR(12) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED', 'CANCELLED')),
    created_by BIGINT NOT NULL REFERENCES iam.users(id),
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION,
    UNIQUE (direction, partner_id, invoice_number),
    CHECK (due_on IS NULL OR due_on >= issued_on)
);
CREATE UNIQUE INDEX ux_sale_invoice_number ON billing.invoices(invoice_number) WHERE direction = 'SALE';
CREATE TABLE billing.invoice_lines (
    id BIGINT IDENTITY PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES billing.invoices(id),
    line_number INT NOT NULL CHECK (line_number > 0),
    product_id BIGINT NULL REFERENCES inventory.products(id),
    description NVARCHAR(500) NOT NULL,
    unit_label NVARCHAR(40) NOT NULL,
    quantity DECIMAL(19,6) NOT NULL CHECK (quantity > 0),
    net_unit_price DECIMAL(19,4) NOT NULL CHECK (net_unit_price >= 0),
    tax_code VARCHAR(20) NOT NULL,
    tax_rate DECIMAL(7,4) NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
    net_amount DECIMAL(19,2) NOT NULL CHECK (net_amount >= 0),
    tax_amount DECIMAL(19,2) NOT NULL CHECK (tax_amount >= 0),
    UNIQUE (invoice_id, line_number)
);
GO
-- All bulk stock writes go through this procedure. SERIAL assets use a future
-- dedicated transactional workflow; they cannot be posted as bulk quantities.
CREATE PROCEDURE inventory.post_stock_movement
    @request_id UNIQUEIDENTIFIER, @product_id BIGINT, @location_id BIGINT,
    @quantity_delta DECIMAL(19,6), @movement_type VARCHAR(20),
    @reference NVARCHAR(120), @performed_by BIGINT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;
        DECLARE @department_id BIGINT;
        SELECT @department_id = w.department_id FROM inventory.locations l
        JOIN inventory.warehouses w ON w.id = l.warehouse_id
        WHERE l.id = @location_id AND l.is_active = 1 AND w.is_active = 1;
        IF @department_id IS NULL OR iam.has_permission(@performed_by, 'warehouse.stock.post', @department_id) = 0
            THROW 51001, 'Stock posting not permitted for this location.', 1;
        IF NOT EXISTS (SELECT 1 FROM inventory.products WHERE id = @product_id AND is_active = 1 AND tracking_mode = 'BULK')
            THROW 51002, 'Only active bulk products can use this procedure.', 1;
        IF NOT EXISTS (SELECT 1 FROM inventory.stock_balances WITH (UPDLOCK, HOLDLOCK)
            WHERE product_id = @product_id AND location_id = @location_id)
            INSERT inventory.stock_balances(product_id, location_id) VALUES (@product_id, @location_id);
        UPDATE inventory.stock_balances SET quantity = quantity + @quantity_delta
        WHERE product_id = @product_id AND location_id = @location_id
            AND quantity + @quantity_delta >= 0;
        IF @@ROWCOUNT <> 1 THROW 51003, 'Insufficient stock.', 1;
        INSERT inventory.stock_movements(request_id, product_id, location_id, quantity_delta, movement_type, reference, performed_by)
        VALUES (@request_id, @product_id, @location_id, @quantity_delta, @movement_type, @reference, @performed_by);
        COMMIT;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        THROW;
    END CATCH;
END;
GO
