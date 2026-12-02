ALTER TABLE purchasing.order_rules ADD CONSTRAINT uq_rule_department UNIQUE(id,department_id);
ALTER TABLE purchasing.orders ADD CONSTRAINT fk_order_rule_department FOREIGN KEY(rule_id,department_id) REFERENCES purchasing.order_rules(id,department_id);
ALTER TABLE purchasing.orders ADD CONSTRAINT ck_order_policy_amount CHECK(rule_id IS NULL OR(total_amount IS NOT NULL AND currency='PLN'));
GO
CREATE OR ALTER TRIGGER purchasing.tr_order_decision_authorization ON purchasing.order_decisions AFTER INSERT AS BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN purchasing.orders o ON o.id=i.order_id
 LEFT JOIN purchasing.order_rules r ON r.id=o.rule_id
 LEFT JOIN purchasing.categories c ON c.id=r.category_id JOIN org.departments dept ON dept.id=o.department_id
 WHERE dept.is_active=0 OR c.is_active=0 OR o.status<>'SUBMITTED' OR o.requested_by=i.decided_by OR r.id IS NULL OR r.is_active=0 OR purchasing.is_current_accountant(i.decided_by)=0
 OR NOT EXISTS(SELECT 1 FROM purchasing.rule_approvers a WHERE a.rule_id=r.id AND a.user_id=i.decided_by)
 OR(r.max_amount IS NOT NULL AND o.total_amount>r.max_amount)
 OR EXISTS(SELECT 1 FROM iam.user_permission_overrides x WHERE x.user_id=i.decided_by AND x.permission_code='orders.approve' AND x.effect='DENY' AND(x.department_id IS NULL OR x.department_id=o.department_id)))
 THROW 51010,'Only a designated current accountant may decide an order; self approval is forbidden.',1;
END;
GO
